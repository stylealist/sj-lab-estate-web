import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { colors } from "../theme";
import { sheetBody, sheetFoot, sheetFrame, sheetHead } from "../sheetLayout";
import { fetchComplexDetail, fetchComplexRentTrades, fetchComplexTrades, formatCount } from "../api";
import DealList from "./DealList";

/** 받아 오는 건수 — 단지 상세의 거래 내역과 같다(서버 상한). */
const TRADE_LIMIT = 500;

/**
 * 이전 가격 보기(2026-12-16 사용자 요청).
 *
 * <p>임장 기록 창에서 호가를 적다가 **그 단지가 예전에 얼마에 팔렸는지** 보려면 창을 닫고
 * 왼쪽 패널의 거래 내역으로 가야 했다. 적던 것을 두고 떠나야 하는 일이라, 기록 창 위에
 * **같은 거래 내역을 창으로** 띄운다.
 *
 * <ul>
 *   <li>표는 단지 상세와 **같은 부품**(`DealList`)이다 — 같은 거래가 두 곳에서 다르게 보이면
 *       같은 것으로 읽히지 않는다.</li>
 *   <li>처음 펼 평형은 **적고 있는 호가의 평형**이다. 그 평형 거래가 없으면 대표 평형을 펴고
 *       그 사실을 적는다(빈 표만 있으면 "기능이 고장 났다" 로 읽힌다).</li>
 *   <li>기록 창(1050) 위에 뜬다(1100). 사진 크게 보기와 같은 높이다 — 둘이 함께 뜨는 일은 없다.</li>
 * </ul>
 */
export default function PriceHistory({ propertyType, aptSeq, complex, askingPyeong, onClose }) {
  const umdNm = (complex && complex.umdNm) || undefined;
  const [detail, setDetail] = useState(null);
  const [pyeong, setPyeong] = useState(null);
  const [mode, setMode] = useState("trade");
  const [trades, setTrades] = useState([]);
  const [rentTrades, setRentTrades] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // 적은 평형의 거래가 없어 대표 평형으로 바꿔 폈을 때 그 평형
  const [missingPyeong, setMissingPyeong] = useState(null);

  // 단지 기본(평형 목록) — 처음 펼 평형을 정한다
  useEffect(() => {
    let alive = true;
    fetchComplexDetail(propertyType, aptSeq, umdNm)
      .then((data) => {
        if (!alive) return;
        setDetail(data);
        const areas = data.areas || [];
        const weight = (a) => Number(a.deal_count) || Number(a.rent_count) || 0;
        const main = areas.slice().sort((a, b) => weight(b) - weight(a))[0];
        const asked = Number(askingPyeong) || 0;
        const hit = asked ? areas.find((a) => Number(a.pyeong) === asked) : null;
        if (asked && !hit) setMissingPyeong(asked);
        setPyeong(hit ? hit.pyeong : main ? main.pyeong : null);
        // 매매 기록이 없으면 전월세를 먼저 편다(매매 탭이 비어 보이지 않게)
        if (data.trade_available === false) setMode("rent");
      })
      .catch((e) => {
        if (!alive) return;
        setError(e.message || "단지 정보를 불러오지 못했습니다.");
        setLoading(false);
      });
    return () => {
      alive = false;
    };
    // 창을 여는 동안 단지는 바뀌지 않는다 — 처음 한 번만 정한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 평형을 고를 때마다 매매 · 전월세를 함께 받는다(탭은 화면에서만 바꾼다)
  useEffect(() => {
    if (!detail) return undefined;
    let alive = true;
    setLoading(true);
    const params = { umdNm, pyeong, limit: TRADE_LIMIT };
    Promise.all([
      fetchComplexTrades(propertyType, aptSeq, params).then((d) => alive && setTrades(d.items || [])),
      fetchComplexRentTrades(propertyType, aptSeq, params).then((d) => alive && setRentTrades(d.items || [])),
    ])
      .catch((e) => alive && setError(e.message || "거래 내역을 불러오지 못했습니다."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [detail, propertyType, aptSeq, umdNm, pyeong]);

  /*
    **Esc 는 이 창만 닫는다.** 기록 창도 Esc 로 닫히는데, 둘 다 받으면 적던 기록까지 한 번에
    사라진다. 캡처 단계에서 먼저 받아 퍼지지 않게 막는다.
  */
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const areas = (detail && detail.areas) || [];
  const rows = mode === "trade" ? trades : rentTrades;

  return createPortal(
    <div
      style={backStyle}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div style={sheetStyle} role="dialog" aria-label="이전 가격">
        <div style={headStyle}>
          <div style={{ minWidth: 0 }}>
            <div style={titleStyle}>이전 가격</div>
            <div style={subStyle}>
              {(complex && complex.aptNm) || aptSeq}
              {umdNm ? ` · ${umdNm}` : ""} · 실거래 신고 기준
            </div>
          </div>
          <button type="button" style={closeStyle} onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </div>

        {/*
          이 칸만 스크롤한다 — 창 머리와 아래 설명은 늘 보인다(sheetLayout.js).
          2026-12-17 사용자 지적("이전 가격 보기 팝업이 깨져서 나온다"): 이 칸이 머리 안에서 열리고
          바로 닫혀, 평형 · 매매/전월세 · 목록이 모두 머리의 가로줄에 끼어 세로로 찌그러졌다.
        */}
        <div style={bodyStyle}>

        {areas.length > 0 && (
          <div style={chipRowStyle}>
            {areas.map((area) => (
              <button
                key={area.pyeong}
                type="button"
                style={area.pyeong === pyeong ? chipActiveStyle : chipStyle}
                onClick={() => setPyeong(area.pyeong)}
                title={`전용 ${Math.round(area.area_min)}~${Math.round(area.area_max)}㎡`}
              >
                {area.pyeong}평
              </button>
            ))}
            <button
              type="button"
              style={pyeong === null ? chipActiveStyle : chipStyle}
              onClick={() => setPyeong(null)}
            >
              전체 평형
            </button>
          </div>
        )}

        {missingPyeong && (
          <p style={noteStyle}>
            적어 둔 {missingPyeong}평은 이 단지 거래 기록에 없습니다. 거래가 가장 많은 평형을 먼저 보여 드립니다.
          </p>
        )}

        <div style={modeRowStyle}>
          {[
            ["trade", "매매"],
            ["rent", "전월세"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              style={mode === key ? modeActiveStyle : modeStyle}
              onClick={() => setMode(key)}
              aria-pressed={mode === key}
            >
              {label}
              {!loading && (
                <span style={modeCountStyle}>
                  {formatCount((key === "trade" ? trades : rentTrades).length)}
                  {(key === "trade" ? trades : rentTrades).length >= TRADE_LIMIT ? "+" : ""}
                </span>
              )}
            </button>
          ))}
        </div>

        {error ? (
          <p style={errorStyle}>{error}</p>
        ) : loading && rows.length === 0 ? (
          <p style={noteStyle}>불러오는 중…</p>
        ) : rows.length === 0 ? (
          <p style={noteStyle}>
            {pyeong ? `${pyeong}평 ` : ""}
            {mode === "trade" ? "매매" : "전월세"} 거래 기록이 없습니다.
          </p>
        ) : (
          <DealList rows={rows} mode={mode} limit={TRADE_LIMIT} maxHeight="min(52vh, 26rem)" />
        )}

        </div>

        <p style={footStyle}>
          평형은 분양 평형입니다(전용면적을 전용률 75%로 환산). 신고가와 ▲▼는 받아 둔 기록 안에서
          견준 값입니다.
        </p>
      </div>
    </div>,
    document.body
  );
}

// ── 스타일 ─────────────────────────────────────────────────────────────────

const backStyle = {
  position: "fixed",
  inset: 0,
  // 기록 창(1050) 위. 헤더(1000·1001)보다도 위다.
  zIndex: 1100,
  background: "rgba(4, 9, 20, 0.55)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "1rem",
};

const sheetStyle = sheetFrame({
  width: "min(560px, 94vw)",
  maxHeight: "90vh",
  boxSizing: "border-box",
  borderRadius: "14px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.surfaceSolid,
  boxShadow: colors.shadow,
  display: "flex",
  flexDirection: "column",
  gap: "0.6rem",
});

const headStyle = { ...sheetHead(), display: "flex", alignItems: "flex-start", gap: "0.6rem" };
// 몸통 — 평형 · 매매/전월세 · 거래 목록. 거래 목록은 제 칸 안에서 또 스크롤한다
const bodyStyle = { ...sheetBody(), display: "flex", flexDirection: "column", gap: "0.6rem" };
const titleStyle = { fontSize: "0.98rem", fontWeight: 700, color: colors.text };
const subStyle = { marginTop: "0.1rem", fontSize: "0.76rem", color: colors.textFaint };

const closeStyle = {
  marginLeft: "auto",
  flexShrink: 0,
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textFaint,
  borderRadius: "999px",
  width: "28px",
  height: "28px",
  fontSize: "0.78rem",
  fontFamily: "inherit",
  cursor: "pointer",
};

const chipRowStyle = { display: "flex", flexWrap: "wrap", gap: "0.3rem" };

/* 단지 상세의 평형 칩과 같은 모양 */
const chipStyle = {
  border: `1px solid ${colors.line}`,
  borderRadius: "999px",
  padding: "0.25rem 0.7rem",
  fontSize: "0.8rem",
  fontWeight: 500,
  fontFamily: "inherit",
  background: colors.raised,
  color: colors.textSoft,
  cursor: "pointer",
  lineHeight: 1.3,
};
const chipActiveStyle = {
  ...chipStyle,
  background: colors.accentSoft,
  border: `1px solid ${colors.accentSolid}`,
  color: colors.accent,
  fontWeight: 600,
};

const modeRowStyle = { display: "flex", gap: "0.3rem" };
const modeStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.35rem",
  border: `1px solid ${colors.line}`,
  borderRadius: "8px",
  padding: "0.32rem 0.75rem",
  fontSize: "0.82rem",
  fontWeight: 600,
  fontFamily: "inherit",
  background: "transparent",
  color: colors.textSoft,
  cursor: "pointer",
};
const modeActiveStyle = {
  ...modeStyle,
  background: colors.accentSoft,
  border: `1px solid ${colors.accentSolid}`,
  color: colors.accent,
};
const modeCountStyle = { fontSize: "0.72rem", fontWeight: 500, color: colors.textFaint };

const noteStyle = { margin: 0, fontSize: "0.82rem", color: colors.textSoft, lineHeight: 1.55 };
const errorStyle = { ...noteStyle, color: colors.danger };
const footStyle = { ...sheetFoot(), margin: 0, fontSize: "0.72rem", color: colors.textFaint, lineHeight: 1.5 };
