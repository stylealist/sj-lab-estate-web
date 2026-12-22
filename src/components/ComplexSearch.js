import React, { useCallback, useEffect, useRef, useState } from "react";

import { fetchComplexSearch } from "../api";
import { colors, rowHeight } from "../theme";

/**
 * 지도 위에 띄우는 전국 단지 검색창.
 *
 * <p>종전에는 **시군구를 먼저 골라야** 단지를 찾을 수 있었다(`/complexes` 는 `sggCd` 필수).
 * "래미안" 처럼 이름만 아는 경우를 받지 못해, 사용자가 지도를 직접 끌고 다녀야 했다.
 * 이 창은 이름만으로 전국에서 찾고, 고르면 **지도가 그 단지로 가고 상세 패널이 열린다.**
 *
 * <p>설계 메모
 * <ul>
 *   <li>**입력마다 부르지 않고 250ms 쉬었을 때 한 번** 부른다(디바운스). 한 글자 칠 때마다
 *       호출하면 네 글자에 네 번이 나가고 응답 순서가 뒤바뀐다.</li>
 *   <li>**늦게 온 응답은 버린다**(`seqRef`). "래" → "래미" 순서로 보냈는데 "래" 가 늦게
 *       도착하면 목록이 과거로 되돌아간다.</li>
 *   <li>2자 미만은 **부르지 않는다**(서버도 빈 목록으로 막지만 호출 자체를 아끼는 게 낫다).</li>
 *   <li>키보드로 쓸 수 있어야 한다 — ↑·↓ 로 옮기고 Enter 로 고르고 Esc 로 닫는다.
 *       검색창은 마우스 없이 쓰는 사람이 가장 많이 쓰는 입구다.</li>
 *   <li>CSS 파일·라이브러리를 쓰지 않는 저장소 규칙에 맞춰 **인라인 스타일**만 쓴다.</li>
 *   <li>**자리는 지도 위 왼쪽 위**다(2026-11-17 사용자 요청). 헤더에 두었더니 ① 오른쪽 묶음이
 *       이미 꽉 차 둘째 줄로 밀려나 접기 버튼과 겹쳐 보였고 ② **헤더를 접으면 검색창도 함께
 *       사라졌다.** 지도 위에 두면 접어도 남고, 호갱노노·카카오맵과 같은 자리라 눈에 익다.
 *       왼쪽 패널을 피하는 거리는 패널이 정한다(`MapSidePanel.mapOverlayLeft`).</li>
 *   <li>바탕이 **지도(밝은 색)** 라 흰 카드 + 그림자로 띄운다 — 헤더에 있을 때의 반투명
 *       어두운 톤을 그대로 쓰면 지도 위에서 글씨가 읽히지 않는다.</li>
 * </ul>
 */
function ComplexSearch({ propertyType, onSelect, disabled }) {
  const [keyword, setKeyword] = useState("");
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [hoveredIndex, setHoveredIndex] = useState(-1);
  const [focused, setFocused] = useState(false);

  const boxRef = useRef(null);
  const inputRef = useRef(null);
  const timerRef = useRef(null);
  const seqRef = useRef(0);

  const trimmed = keyword.trim();

  // ── 검색 호출(디바운스 + 늦은 응답 버리기) ────────────────────────────────
  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (trimmed.length < 2) {
      setItems([]);
      setLoading(false);
      setFailed(false);
      setActiveIndex(-1);
      return undefined;
    }
    setLoading(true);
    setFailed(false);
    const mySeq = seqRef.current + 1;
    seqRef.current = mySeq;
    timerRef.current = setTimeout(() => {
      fetchComplexSearch(propertyType, trimmed, 20)
        .then((res) => {
          if (seqRef.current !== mySeq) return; // 늦게 온 응답
          setItems((res && res.items) || []);
          setActiveIndex(-1);
          setLoading(false);
        })
        .catch(() => {
          if (seqRef.current !== mySeq) return;
          setItems([]);
          setFailed(true);
          setLoading(false);
        });
    }, 250);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [trimmed, propertyType]);

  // 바깥을 누르면 닫는다.
  useEffect(() => {
    const onDocDown = (event) => {
      if (boxRef.current && !boxRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, []);

  const choose = useCallback(
    (item) => {
      if (!item) return;
      setOpen(false);
      setKeyword("");
      setItems([]);
      setActiveIndex(-1);
      if (inputRef.current) inputRef.current.blur();
      if (onSelect) onSelect(item);
    },
    [onSelect]
  );

  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (!open || items.length === 0) {
      if (event.key === "ArrowDown" && items.length > 0) setOpen(true);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % items.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? items.length - 1 : prev - 1));
    } else if (event.key === "Enter") {
      // 아무것도 고르지 않은 상태의 Enter 는 **첫 결과**를 고른다(가장 흔한 동작).
      event.preventDefault();
      choose(items[activeIndex >= 0 ? activeIndex : 0]);
    }
  };

  const showPanel = open && trimmed.length >= 2;
  const highlighted = hoveredIndex >= 0 ? hoveredIndex : activeIndex;

  return (
    <div style={wrapStyle} ref={boxRef}>
      <div style={focused ? { ...fieldStyle, ...fieldFocusStyle } : fieldStyle}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={iconStyle}>
          <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="1.8" />
          <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          type="text"
          value={keyword}
          disabled={disabled}
          placeholder={
            propertyType === "offi"
              ? "오피스텔명 · 주소로 전국 검색"
              : propertyType === "villa"
                ? "빌라명 · 동 · 주소로 전국 검색"
                : propertyType === "rh"
                  ? "빌라명 · 주소로 전국 검색"
                  : propertyType === "sh"
                    ? "동 이름으로 단독·다가구 검색"
                    : "단지명 · 주소로 전국 검색"
          }
          aria-label={
            propertyType === "offi"
              ? "오피스텔명이나 주소로 전국 검색"
              : propertyType === "villa"
                ? "빌라명이나 동 이름으로 전국 검색"
                : propertyType === "rh"
                  ? "빌라명이나 주소로 전국 검색"
                  : propertyType === "sh"
                    ? "동 이름으로 단독·다가구 검색"
                    : "단지명이나 주소로 전국 검색"
          }
          autoComplete="off"
          style={inputStyle}
          onChange={(event) => {
            setKeyword(event.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setFocused(true);
            if (trimmed.length >= 2) setOpen(true);
          }}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
        />
        {keyword !== "" && (
          <button
            type="button"
            aria-label="검색어 지우기"
            style={clearButtonStyle}
            onClick={() => {
              setKeyword("");
              setItems([]);
              setOpen(false);
              if (inputRef.current) inputRef.current.focus();
            }}
          >
            ✕
          </button>
        )}
      </div>

      {showPanel && (
        <div style={panelStyle} role="listbox">
          {loading && <div style={noteStyle}>찾는 중…</div>}

          {!loading && failed && <div style={noteStyle}>검색에 실패했습니다. 잠시 뒤 다시 시도해 주세요.</div>}

          {!loading && !failed && items.length === 0 && (
            <div style={noteStyle}>
              <b style={noteStrongStyle}>{trimmed}</b> 로 찾은 단지가 없습니다.
              <span style={noteHintStyle}>
                {propertyType === "offi"
                  ? "이름 일부(파크하비오)나 주소(문정동 618)를 넣어 보세요."
                  : propertyType === "villa"
                    ? "빌라명(현대빌라)이나 동 이름(역삼동 · 논현동 단독)을 넣어 보세요."
                    : propertyType === "rh"
                      ? "이름 일부(현대빌라)나 주소(역삼동 618)를 넣어 보세요."
                      : propertyType === "sh"
                        ? "법정동 이름(역삼동 · 논현동)을 넣어 보세요."
                        : "이름 일부(래미안)나 주소(대치동 316 · 삼성로 212)를 넣어 보세요."}
              </span>
            </div>
          )}

          {!loading &&
            !failed &&
            items.map((item, index) => {
              const hasCoords = Number.isFinite(Number(item.lon)) && Number.isFinite(Number(item.lat));
              return (
                <button
                  type="button"
                  key={`${item.apt_seq}-${index}`}
                  role="option"
                  aria-selected={index === activeIndex}
                  style={index === highlighted ? { ...rowStyle, ...rowActiveStyle } : rowStyle}
                  onMouseEnter={() => setHoveredIndex(index)}
                  onMouseLeave={() => setHoveredIndex(-1)}
                  onClick={() => choose(item)}
                >
                  <span style={rowMainStyle}>
                    <span style={rowNameStyle}>{item.apt_nm || "(이름 없음)"}</span>
                    {/*
                      **주소로 걸린 줄은 그 주소를 보여 준다**(2026-12-04). 읍면동까지만 적으면
                      "왜 이게 나왔지" 가 된다 — 넣은 글자가 어디에 맞았는지 보여야 한다.
                      이름으로 걸린 줄은 종전처럼 지역만 적는다(주소까지 적으면 길어진다).
                    */}
                    <span style={rowRegionStyle}>
                      {item.matched_by === "address"
                        ? [item.sgg_nm, item.address_jibun || item.umd_nm].filter(Boolean).join(" ")
                        : [item.sgg_nm, item.umd_nm].filter(Boolean).join(" ")}
                      {item.build_year ? ` · ${item.build_year}년` : ""}
                    </span>
                    {item.matched_by === "address" && item.address_road && (
                      <span style={rowRoadStyle}>{item.address_road}</span>
                    )}
                  </span>
                  <span style={rowSideStyle}>
                    {Number(item.deal_count) > 0 && (
                      <span style={rowCountStyle}>{Number(item.deal_count).toLocaleString()}건</span>
                    )}
                    {/* 매매가 0 인 단지(전국 3,053개)는 미리 알린다 — 고르면 매매 화면이 비어 있다. */}
                    {Number(item.trade_count) === 0 && Number(item.rent_count) > 0 && (
                      <span style={rowRentOnlyStyle}>전월세만</span>
                    )}
                    {/* 좌표가 없으면 지도를 옮길 수 없다 — 미리 알려 준다(전체의 1.2%). */}
                    {!hasCoords && <span style={rowNoCoordStyle}>위치 없음</span>}
                  </span>
                </button>
              );
            })}

          {!loading && !failed && items.length >= 20 && (
            <div style={moreNoteStyle}>더 많은 단지가 있습니다 — 이름을 더 넣어 좁혀 보세요.</div>
          )}
        </div>
      )}
    </div>
  );
}

const wrapStyle = { position: "relative", flexShrink: 0 };

// 지도 위에 뜨는 카드. 헤더와 같은 딥 네이비 톤이고(`theme.js`), 폭은 화면이 좁을 때
// 지도를 다 덮지 않도록 한 번 줄인다.
const fieldStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.45rem",
  // 좁은 화면에서는 남는 만큼만 차지한다(100vw-8rem 은 폰에서 여전히 넘쳤다)
  width: "min(17rem, calc(100vw - 5.5rem))",
  maxWidth: "100%",
  // 높이는 조건 거르개와 **같은 값**을 받는다(`theme.js` 의 rowHeight) — 각자 여백으로
  // 정하면 1~2px 어긋난다. 그래서 위아래 여백을 주지 않고 가운데 정렬로 맞춘다.
  height: rowHeight,
  boxSizing: "border-box",
  padding: "0 0.55rem 0 0.7rem",
  borderRadius: "999px",
  border: `1px solid ${colors.line}`,
  background: colors.surface,
  boxShadow: colors.shadowSoft,
  transition: "border-color 0.15s ease, box-shadow 0.15s ease",
};

// 바탕 스타일이 `border` 줄임말을 쓰므로 여기서도 **줄임말로** 덮어쓴다.
// `borderColor` 만 바꾸면 React 가 "줄임말과 낱개 속성을 섞지 말라"고 경고하고
// 포커스를 풀 때 테두리가 사라지는 일이 생긴다(2026-11-17 콘솔 경고로 확인).
const fieldFocusStyle = {
  border: `1px solid ${colors.lineStrong}`,
  boxShadow: colors.shadow,
};

const iconStyle = { flexShrink: 0, color: colors.textFaint };

const inputStyle = {
  flex: 1,
  minWidth: 0,
  border: "none",
  outline: "none",
  background: "transparent",
  color: colors.text,
  fontSize: "0.86rem",
  fontFamily: "inherit",
};

const clearButtonStyle = {
  flexShrink: 0,
  border: "none",
  background: "transparent",
  color: colors.textFaint,
  cursor: "pointer",
  fontSize: "0.75rem",
  lineHeight: 1,
  padding: "0.15rem",
};

// 검색창이 **왼쪽 위**에 있으므로 목록도 왼쪽에 맞춰 내려온다(오른쪽 정렬이면 지도 밖으로 나간다).
const panelStyle = {
  position: "absolute",
  top: "calc(100% + 0.4rem)",
  left: 0,
  width: "min(22rem, calc(100vw - 8rem))",
  maxHeight: "22rem",
  overflowY: "auto",
  overscrollBehavior: "contain",
  background: colors.surfaceSolid,
  borderRadius: "0.7rem",
  border: `1px solid ${colors.line}`,
  boxShadow: colors.shadow,
  zIndex: 1200,
  padding: "0.3rem",
};

const noteStyle = {
  padding: "0.7rem 0.6rem",
  fontSize: "0.82rem",
  color: colors.textSoft,
  display: "flex",
  flexDirection: "column",
  gap: "0.2rem",
};

const noteStrongStyle = { color: colors.text };
const noteHintStyle = { fontSize: "0.76rem", color: colors.textFaint };

const rowStyle = {
  width: "100%",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.6rem",
  padding: "0.48rem 0.55rem",
  border: "none",
  borderRadius: "0.5rem",
  background: "transparent",
  cursor: "pointer",
  textAlign: "left",
  fontFamily: "inherit",
};

const rowActiveStyle = { background: colors.raisedHover };

const rowMainStyle = { display: "flex", flexDirection: "column", gap: "0.1rem", minWidth: 0 };

const rowNameStyle = {
  fontSize: "0.87rem",
  fontWeight: 600,
  color: colors.text,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const rowRegionStyle = {
  fontSize: "0.76rem",
  color: colors.textFaint,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

/* 도로명 주소 — 지번 줄 아래에 한 단 더 옅게 */
const rowRoadStyle = {
  fontSize: "0.72rem",
  color: colors.textFaint,
  opacity: 0.85,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const rowSideStyle = { flexShrink: 0, display: "flex", alignItems: "center", gap: "0.35rem" };

const rowCountStyle = { fontSize: "0.76rem", color: colors.textSoft, fontVariantNumeric: "tabular-nums" };

// "전월세만" 표식. 지도 말풍선의 청록과 **같은 계열**로 맞춰, 목록과 지도에서 같은 것이
// 같은 색으로 보이게 한다.
const rowRentOnlyStyle = {
  flexShrink: 0,
  fontSize: "0.68rem",
  color: colors.teal,
  background: colors.tealSoft,
  border: `1px solid ${colors.teal}33`,
  borderRadius: "999px",
  padding: "0.05rem 0.35rem",
  whiteSpace: "nowrap",
};

const rowNoCoordStyle = {
  fontSize: "0.7rem",
  color: colors.warn,
  background: colors.warnSoft,
  border: `1px solid ${colors.warnLine}`,
  borderRadius: "999px",
  padding: "0.1rem 0.35rem",
};

const moreNoteStyle = {
  padding: "0.45rem 0.6rem 0.3rem",
  fontSize: "0.75rem",
  color: colors.textFaint,
  borderTop: `1px solid ${colors.line}`,
  marginTop: "0.2rem",
};

export default ComplexSearch;