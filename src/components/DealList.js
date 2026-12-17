import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { colors } from "../theme";
import { formatManwon, formatManwonShort } from "../api";

/*
  거래 내역 표(2026-12-16 단지 상세에서 떼어 냄).

  **단지 상세의 왼쪽 패널**과 **임장 기록 창의 "이전 가격 보기"** 두 곳이 같은 표를 쓴다.
  같은 거래를 두 곳에서 다르게 그리면(신고가 표시가 한쪽에만 있다든지) 같은 것으로 읽히지
  않아, 표 · 신고가/직전 대비 표시 · 머리말 맞춤을 통째로 이 파일 하나에 둔다.
*/

/**
 * 월세를 전세로 환산할 때 쓰는 **전월세전환율**(연).
 *
 * <p>월세 거래는 보증금만 보면 전세보다 훨씬 싸 보여 **나란히 둘 수 없다.** 그래서
 * `보증금 + 월세 × 12 ÷ 전환율` 로 "전세라면 얼마쯤"을 함께 적는다.
 *
 * <p><b>이 값은 가정이다.</b> 실제 전환율은 지역·시기마다 다르고(최근 수도권 아파트는 4~5%대)
 * 원천 데이터에는 없다. 그래서 화면에 <b>"연 5% 기준"이라고 밝혀 적는다</b> — 평형을 전용률
 * 0.75 로 환산하면서 전용 ㎡를 함께 적어 두는 것과 같은 규칙이다. 숨기고 쓰면 사람들이
 * 원천 숫자로 오해한다.
 */
export const RENT_TO_JEONSE_RATE = 0.05;

/** 월세를 전세로 환산한 금액(만원). 전세 거래(월세 0)는 보증금 그대로다. */
export function toJeonseEquivalent(deposit, monthlyRent) {
  const base = Number(deposit) || 0;
  const monthly = Number(monthlyRent) || 0;
  if (monthly <= 0) return base;
  return base + (monthly * 12) / RENT_TO_JEONSE_RATE;
}

/**
 * 거래 내역 표.
 *
 * @param rows      서버가 준 거래(최근 계약일이 위)
 * @param mode      `trade`(매매) · `rent`(전월세)
 * @param maxHeight 몸통 높이 상한. 패널은 17rem, 창은 더 크게 쓴다
 * @param limit     받아 온 상한. 이만큼 찼으면 "더 있습니다" 를 적는다
 */
export default function DealList({ rows, mode, maxHeight = "17rem", limit }) {
  /**
   * 거래 한 건씩 **그때까지의 최고가인지**와 **직전 거래 대비 얼마인지**.
   *
   * <p>목록은 최근 것이 위라 <b>아래(오래된 것)부터</b> 훑으며 최고가와 직전 금액을 들고 온다.
   * 전월세는 <b>전세끼리만</b> 견준다 — 월세와 섞으면 보증금이 작은 월세가 "폭락"으로 보인다.
   *
   * <p><b>"신고가" 는 받아 둔 기록(최근 500건) 안에서라는 뜻이다.</b> 더 오래된 거래는 받지
   * 않으므로 말풍선에 그 사실을 적는다 — 그냥 "신고가" 로만 두면 원천이 보증한 값으로 읽힌다.
   */
  const marks = useMemo(() => {
    const amountOf = (row) => {
      if (mode === "trade") return Number(row.deal_amount) || 0;
      // 전월세는 전세(월세 0)만 견준다
      return Number(row.monthly_rent) > 0 ? 0 : Number(row.deposit) || 0;
    };
    const out = new Array(rows.length).fill(null);
    let best = 0;
    let prev = 0;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const amount = amountOf(rows[i]);
      if (amount <= 0) continue;
      out[i] = {
        high: best > 0 && amount > best,
        diff: prev > 0 ? ((amount - prev) / prev) * 100 : null,
      };
      if (amount > best) best = amount;
      prev = amount;
    }
    return out;
  }, [rows, mode]);

  return (
    <>
      <ScrollTable
        widths={COL_WIDTHS}
        maxHeight={maxHeight}
        head={
          <tr>
            <th style={thStyle}>계약일</th>
            <th style={thNumStyle}>층</th>
            <th style={thNumStyle}>전용(㎡)</th>
            <th style={thNumStyle}>{mode === "trade" ? "거래가" : "보증금 / 월세"}</th>
          </tr>
        }
      >
              {rows.map((row, idx) => (
                <tr key={`${row.deal_year}-${row.deal_month}-${row.deal_day}-${idx}`}>
                  <td style={tdStyle}>
                    {String(row.deal_year).slice(2)}.{String(row.deal_month).padStart(2, "0")}.
                    {String(row.deal_day).padStart(2, "0")}
                  </td>
                  <td style={tdNumStyle}>{row.floor}</td>
                  <td style={tdNumStyle}>{Number(row.exclu_use_ar).toFixed(1)}</td>
                  {mode === "trade" ? (
                    <td style={{ ...tdNumStyle, fontWeight: 600 }}>
                      {formatManwon(row.deal_amount)}
                      <DealMark mark={marks[idx]} />
                    </td>
                  ) : (
                    <td style={tdNumStyle}>
                      <strong style={{ color: Number(row.monthly_rent) > 0 ? colors.text : colors.teal }}>
                        {row.deposit ? formatManwon(row.deposit) : "보증금 없음"}
                        {Number(row.monthly_rent) > 0
                          ? ` / ${Number(row.monthly_rent).toLocaleString()}만`
                          : ""}
                      </strong>
                      {/* 월세는 보증금만 보면 전세보다 싸 보인다 — 전세로 환산한 값을 함께 적는다 */}
                      {Number(row.monthly_rent) > 0 && (
                        <span style={cellSubStyle} title="보증금 + 월세 × 12 ÷ 연 5%(가정)">
                          전세로 치면 {formatManwonShort(toJeonseEquivalent(row.deposit, row.monthly_rent))}
                        </span>
                      )}
                      <span style={cellSubStyle}>
                        {Number(row.monthly_rent) > 0 ? "월세" : "전세"}
                        {row.contract_type ? ` · ${row.contract_type}` : ""}
                      </span>
                      <DealMark mark={marks[idx]} />
                    </td>
                  )}
                </tr>
              ))}
      </ScrollTable>
      {limit && rows.length >= limit && (
        <p style={moreNoteStyle}>
          가장 최근 {limit.toLocaleString()}건까지 보여 줍니다 — 더 오래된 거래도 있습니다.
        </p>
      )}
    </>
  );
}

/**
 * 거래 한 건에 붙는 표시 — <b>신고가</b>와 <b>직전 대비</b>.
 *
 * <p>거래 목록이 숫자 나열이라 "이게 비싼 건지 싼 건지" 가 보이지 않았다. 두 가지만 붙여도
 * 흐름이 읽힌다. 색은 시장에서 쓰는 대로 <b>오름 빨강 · 내림 파랑</b>이다.
 *
 * <p>첫 거래(견줄 것이 없는 가장 오래된 한 건)에는 아무것도 붙이지 않는다 — 0% 로 적으면
 * "변동 없음" 으로 읽힌다.
 */
function DealMark({ mark }) {
  if (!mark || (!mark.high && mark.diff === null)) return null;
  const rise = mark.diff !== null && mark.diff > 0;
  return (
    <span style={markRowStyle}>
      {mark.high && (
        <span style={highBadgeStyle} title="받아 둔 기록(최근 500건) 안에서 가장 높은 금액입니다">
          신고가
        </span>
      )}
      {mark.diff !== null && Math.abs(mark.diff) >= 0.05 && (
        <span
          style={{ ...diffBadgeStyle, color: rise ? colors.danger : colors.accent }}
          title="같은 평형의 직전 거래와 견준 값입니다"
        >
          {rise ? "▲" : "▼"} {Math.abs(mark.diff).toFixed(1)}%
        </span>
      )}
    </span>
  );
}

const COL_WIDTHS = ["25%", "13%", "20%", "42%"];

/** 두 표에 같은 칸 너비를 넣는다(한 곳만 고치면 어긋나므로 함께 쓴다). */
function Cols({ widths }) {
  return (
    <colgroup>
      {widths.map((width, index) => (
        <col key={index} style={{ width }} />
      ))}
    </colgroup>
  );
}

/**
 * **머리말은 고정, 몸통만 스크롤하는 표 틀**(2026-12-17 떼어 냄).
 *
 * <p>거래 내역과 단지 상세의 <b>월별 매매 · 전월세</b> 표가 함께 쓴다(사용자 요청: "월별 매매가
 * 수가 많아질수록 아래로 쭉 나열돼 나와 — 거래 내역처럼"). 종전에는 월별 표가 맨 바깥 표라
 * 기간을 길게 잡으면 패널이 수백 줄로 늘어 아래 주변 환경까지 한참 내려가야 했다.
 *
 * <p><b>머리말과 몸통을 따로 둔다</b>(2026-12-09 사용자 요청). 한 상자 안에서 머리말만 위에
 * 붙이면(sticky) 스크롤 막대가 머리말 옆까지 올라와 머리말이 반쯤 잘려 보였다.
 * 두 표의 칸 너비는 <b>`tableLayout: fixed` + 같은 `colgroup`</b> 으로 맞춘다.
 *
 * @param widths    칸 너비(합 100%). 머리말 · 몸통 두 표에 같이 들어간다
 * @param head      `<tr>` 하나(머리말 줄)
 * @param children  몸통의 `<tr>` 들
 * @param maxHeight 몸통 높이 상한 — 넘으면 그 안에서 스크롤한다
 */
export function ScrollTable({ widths, head, children, maxHeight = "17rem" }) {
  /*
    몸통에 생긴 **스크롤 막대 두께**를 재어 머리말 오른쪽에 같은 여백을 준다(2026-12-09).
    머리말과 몸통이 다른 상자라 맞추지 않으면 마지막 칸이 막대 두께만큼 어긋난다.
    운영체제·브라우저마다 두께가 달라 값을 적어 두지 않고 **실제로 잰다.**

    **매 렌더 뒤에 다시 잰다.** "내용이 바뀔 때만" 재면 상자가 제 크기를 갖기 전에 재서
    늘 0 이 나왔다. 값이 같으면 상태를 바꾸지 않으므로 되풀이되지 않는다.
  */
  const bodyRef = useRef(null);
  const [gutter, setGutter] = useState(0);
  useLayoutEffect(() => {
    const box = bodyRef.current;
    const width = box ? Math.max(0, box.offsetWidth - box.clientWidth) : 0;
    setGutter((prev) => (prev === width ? prev : width));
  });
  return (
    <div style={boxStyle}>
      <div style={headBoxStyle(gutter)}>
        <table style={tableStyle}>
          <Cols widths={widths} />
          <thead>{head}</thead>
        </table>
      </div>
      <div ref={bodyRef} style={{ ...bodyBoxStyle, maxHeight }}>
        <table style={tableStyle}>
          <Cols widths={widths} />
          <tbody>{children}</tbody>
        </table>
      </div>
    </div>
  );
}

// ── 스타일(단지 상세에서 옮겨 온 값 그대로) ─────────────────────────────────

const tableStyle = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: "0.84rem",
  fontVariantNumeric: "tabular-nums",
  tableLayout: "fixed",
};

/*
  머리말 바탕은 **불투명한 색**이다(2026-12-09). 반투명이면 아래로 행이 지나가며 비쳐
  글자가 두 겹으로 읽혔다. 밑줄은 머리말 칸(`headBoxStyle`)이 그린다.
*/
const thStyle = {
  textAlign: "left",
  padding: "0.4rem 0.4rem",
  color: colors.textSoft,
  fontWeight: 600,
  fontSize: "0.78rem",
  whiteSpace: "nowrap",
  background: colors.raisedSolid,
  border: "none",
};
const thNumStyle = { ...thStyle, textAlign: "right" };

const tdStyle = {
  padding: "0.45rem 0.4rem",
  borderBottom: `1px solid ${colors.line}`,
  color: colors.text,
  lineHeight: 1.45,
  whiteSpace: "nowrap",
};
const tdNumStyle = { ...tdStyle, textAlign: "right", fontWeight: 500 };

const cellSubStyle = { display: "block", fontSize: "0.74rem", color: colors.textFaint, lineHeight: 1.35 };

const boxStyle = {
  border: `1px solid ${colors.line}`,
  borderRadius: "10px",
  background: colors.raised,
  overflow: "hidden",
};

/** 머리말 칸. 몸통의 스크롤 막대 두께만큼 오른쪽에 여백을 줘야 마지막 칸이 맞는다. */
const headBoxStyle = (gutter) => ({
  paddingRight: gutter ? gutter + "px" : 0,
  background: colors.raisedSolid,
  borderBottom: `1px solid ${colors.line}`,
});

/**
 * 몸통 칸 — 여기에만 스크롤이 생긴다. `overscrollBehavior: contain` 은 상자 끝에서
 * 바깥(패널 · 창)이 따라 움직이지 않게 막는다(스크롤이 두 겹이라 필요하다).
 */
const bodyBoxStyle = {
  overflowY: "auto",
  overflowX: "hidden",
  overscrollBehavior: "contain",
  WebkitOverflowScrolling: "touch",
};

const moreNoteStyle = { margin: "0.4rem 0 0", fontSize: "0.76rem", color: colors.textFaint, lineHeight: 1.5 };

const markRowStyle = {
  display: "flex",
  justifyContent: "flex-end",
  alignItems: "center",
  gap: "0.3rem",
  marginTop: "0.15rem",
};

const highBadgeStyle = {
  fontSize: "0.68rem",
  fontWeight: 700,
  color: colors.warn,
  background: colors.warnSoft,
  border: `1px solid ${colors.warnLine}`,
  borderRadius: "999px",
  padding: "0.02rem 0.32rem",
  lineHeight: 1.5,
  whiteSpace: "nowrap",
};

const diffBadgeStyle = { fontSize: "0.72rem", fontWeight: 600, whiteSpace: "nowrap" };
