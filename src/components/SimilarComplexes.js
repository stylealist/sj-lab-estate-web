import React, { useEffect, useRef, useState } from "react";
import { colors } from "../theme";
import { fetchSimilarComplexes, formatManwon } from "../api";

/**
 * 비슷한 단지(2026-12-24, 임장 노트 "후보 고르기").
 *
 * <p>지금 보는 단지와 <b>평당가 · 전세가율 · 준공 · 대표 평형 · 거래량 · 주변 시설 거리</b>가 닮은
 * 단지를 다섯 곳 보여 준다. 계산은 AI 서버(fast-api-ai)가 한다 — 특징을 표준화한 뒤 가장 가까운
 * 이웃을 고르고, k-평균으로 묶은 "단지 유형" 이름을 함께 준다. <b>가격을 예측하지 않는다.</b>
 *
 * <p><b>한 목록이다</b>(같은 날 사용자 지적으로 바꿈). 처음에는 가까운 곳 · 같은 시도 · 전국을 탭으로
 * 나눴는데 "같은 시도는 경기도 · 서울 단위라 보던 지역과 너무 다르다" 는 말을 들었다. 지금은 서버가
 * 20km 안에서만 고르고, 가까울수록 · 같은 구일수록 앞에 둔다. 화면은 받은 순서 그대로 보여 준다.
 *
 * <p>서버가 아직 준비되지 않았거나(`ready:false`) 부르지 못하면 <b>이 칸만</b> 숨긴다 — 주변 환경과
 * 같은 규칙이다. 단지 상세의 가격 · 추세는 이 값을 기다리지 않는다.
 *
 * <p><b>머리의 i 버튼</b>(같은 날 사용자 요청: "어떤 부분을 고려해서 추천했는지 알려주면 좋겠어")을
 * 누르면 칸 안에 작은 설명 창이 뜬다. 내용은 fast-api-ai `service/similar_complex.py` 의 `FEATURES`
 * (무게) · `NEAR_KM` · `GEO_*` 와 맞춰 적었다 — <b>그쪽 특징이나 무게를 바꾸면 `CRITERIA` 도 고칠 것.</b>
 * 패널이 접고 펴는 데 `transform` 을 써서 `position: fixed` 는 패널에 갇힌다. 그래서 칸(`boxStyle`)에
 * 붙는 absolute 창으로 두고, 바깥을 누르거나 Esc 를 누르면 닫는다.
 *
 * @param inTab 단지 상세의 탭 안에 놓였는지. 그렇다면 숨기는 대신 이유를 적는다.
 * @param onSelectComplex 고르면 그 단지 상세를 열고 지도를 옮긴다(검색에서 고른 것과 같은 동작).
 */
function SimilarComplexes({ propertyType = "apt", aptSeq, onSelectComplex, inTab = false }) {
  const kind = KIND_TEXT[propertyType] || KIND_TEXT.apt;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const infoRef = useRef(null);

  // 설명 창: 바깥을 누르거나 Esc 로 닫는다. 다른 단지로 넘어가면 닫는다.
  useEffect(() => {
    if (!infoOpen) return undefined;
    const onDown = (e) => {
      if (infoRef.current && !infoRef.current.contains(e.target)) setInfoOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setInfoOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [infoOpen]);
  useEffect(() => setInfoOpen(false), [aptSeq]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchSimilarComplexes(propertyType, aptSeq, 5)
      .then((body) => {
        if (!alive) return;
        setData(body);
        setFailed(false);
      })
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [propertyType, aptSeq]);

  // 서버를 못 부르거나 설정이 없으면 칸을 그리지 않는다(오류를 띄우지 않는다).
  // 단지 상세의 "비슷한 단지" 탭 안(`inTab`)이면 빈 탭이 되므로 그 이유를 한 줄로 적는다.
  const quiet = (text) => (inTab ? <p style={tabNoteStyle}>{text}</p> : null);
  if (failed) return quiet("비슷한 단지를 불러오지 못했습니다. 잠시 뒤 다시 열어 보세요.");
  if (!data && loading) return quiet("불러오는 중…");
  if (data && !data.ready && data.reason !== "BUILDING") return quiet("비슷한 단지를 찾는 서버가 아직 준비되지 않았습니다.");

  const items = (data && data.items) || [];
  const base = data && data.base;

  return (
    <div style={boxStyle}>
      <div style={headStyle} ref={infoRef}>
        <span style={titleWrapStyle}>
          <span style={titleStyle}>비슷한 단지</span>
          <button
            type="button"
            style={infoButtonStyle}
            onClick={() => setInfoOpen((v) => !v)}
            aria-label="비슷한 단지를 고르는 기준"
            aria-expanded={infoOpen}
            title="고르는 기준"
          >
            <span style={infoOpen ? { ...infoDotStyle, ...infoDotOnStyle } : infoDotStyle}>i</span>
          </button>
        </span>
        <span style={rangeStyle}>{(data && data.max_km) || 20}km 안 · 가까운 순으로 견줌</span>
        {infoOpen && (
          <div style={infoPopStyle} role="dialog" aria-label="비슷한 단지를 고르는 기준">
            <div style={infoHeadStyle}>
              <span style={infoTitleStyle}>이렇게 골랐습니다</span>
              <button type="button" style={infoCloseStyle} onClick={() => setInfoOpen(false)} aria-label="닫기">
                ×
              </button>
            </div>
            {criteriaFor(kind).map((group) => (
              <div key={group.title} style={infoGroupStyle}>
                <div style={infoGroupTitleStyle}>{group.title}</div>
                <ul style={infoListStyle}>
                  {group.lines.map((line) => (
                    <li key={line} style={infoLineStyle}>
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p style={infoNoteStyle}>
              {formatWindow(data && data.window_from)}매매가 3건 이상인 {kind.name}끼리만 견줍니다. 지난 거래로
              닮은 곳을 고를 뿐 시세를 예측하지 않습니다.
            </p>
          </div>
        )}
      </div>

      {data && !data.ready ? (
        <p style={noteStyle}>서버가 단지마다 특징을 모으는 중입니다. 몇 분 뒤 다시 열어 보세요.</p>
      ) : data && data.available === false ? (
        <p style={noteStyle}>{data.message || "이 단지는 견줄 수 있는 거래가 부족합니다."}</p>
      ) : (
        <>
          {base && base.cluster && (
            <p style={typeStyle}>
              이 단지 유형 <span style={typeValueStyle}>{base.cluster.label}</span>
            </p>
          )}
          {items.length === 0 ? (
            <p style={noteStyle}>
              {(data && data.max_km) || 20}km 안에 견줄 {kind.name}{kind.josaGa} 없습니다.
            </p>
          ) : (
            <ul style={listStyle} aria-busy={loading}>
              {items.map((item) => (
                <li key={item.apt_seq} style={{ listStyle: "none" }}>
                  <button
                    type="button"
                    style={loading ? { ...rowStyle, opacity: 0.55 } : rowStyle}
                    onClick={() => onSelectComplex && onSelectComplex(item)}
                    title={`${item.apt_nm} 상세 보기`}
                  >
                    <span style={rowTopStyle}>
                      <span style={nameStyle}>{item.apt_nm}</span>
                      <span style={priceStyle}>평당 {formatManwon(item.price_per_pyeong)}</span>
                    </span>
                    <span style={placeStyle}>
                      {[item.same_sgg === false ? item.sgg_nm : null, item.umd_nm].filter(Boolean).join(" ")}
                      {formatKm(item.distance_km)}
                    </span>
                    <span style={reasonStyle}>{(item.reasons || []).join(" · ")}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <p style={footStyle}>
        {formatWindow(data && data.window_from)}매매 · 전세 · 준공 · 평형 · 주변 시설 거리와 떨어진
        거리를 함께 견준 결과입니다. 시세를 예측하지 않습니다.
      </p>
    </div>
  );
}

export default SimilarComplexes;

const tabNoteStyle = { margin: "0.5rem 0 0", fontSize: "0.84rem", color: colors.textSoft, lineHeight: 1.55 };

/**
 * 설명 창 내용. fast-api-ai 의 무게 순서대로 묶었다(평당가 2.2 > 준공 1.3 · 평형 1.2 > 전세가율 ·
 * 초등학교 0.9 > 단지 규모 0.8 > 거래량 0.6 · 중학교 · 공원 0.5 > 버스 · 편의점 · 병원 0.4). 거기를 바꾸면 여기도 고칠 것.
 */
/**
 * 종류마다 바뀌는 말(2026-12-24, 오피스텔 · 빌라에도 비슷한 단지를 붙이며). 서버가 종류마다 색인을 따로 둬
 * <b>같은 종류끼리만</b> 견준다. 오피스텔 · 빌라는 건물 한 동이라 "단지 규모" 대신 "대지 넓이" 라고 부른다
 * (fast-api-ai `KINDS` 의 size_label 과 같은 말).
 */
const KIND_TEXT = {
  apt: { name: "아파트", josaGa: "가", size: "단지 규모", sizeNote: "단지 규모는 세대수 자료가 없어 지도에 그린 단지 영역의 넓이로 견줍니다." },
  offi: { name: "오피스텔", josaGa: "이", size: "대지 넓이", sizeNote: "대지 넓이는 지도에 그린 건물 영역(필지)의 넓이입니다." },
  villa: {
    name: "연립 · 다세대",
    josaGa: "가",
    size: "대지 넓이",
    sizeNote: "대지 넓이는 지도에 그린 건물 영역(필지)의 넓이입니다. 단독 · 다가구는 견주지 않습니다.",
  },
};

/** 설명 창 내용을 종류에 맞춘다. 첫 묶음(어디서 찾나)과 "함께 보는 것" 의 넓이 말만 바뀐다. */
function criteriaFor(kind) {
  return CRITERIA.map((group) => {
    if (group.title === "어디서 찾나") {
      return { ...group, lines: [`지금 단지에서 20km 안의 ${kind.name}만 봅니다.`, group.lines[1]] };
    }
    if (group.title === "함께 보는 것") {
      return { ...group, lines: [group.lines[0], `전세가율 · ${kind.size} · 거래량`, kind.sizeNote] };
    }
    return group;
  });
}

const CRITERIA = [
  {
    title: "어디서 찾나",
    lines: ["지금 단지에서 20km 안의 아파트만 봅니다.", "닮은 정도가 같으면 가까운 곳 · 같은 구 · 같은 시도를 앞에 둡니다."],
  },
  {
    title: "가장 크게 보는 것",
    lines: ["평당가(매매 가운데값)"],
  },
  {
    title: "함께 보는 것",
    lines: [
      "준공 연차 · 대표 평형",
      "전세가율 · 단지 규모 · 거래량",
      "단지 규모는 세대수 자료가 없어 지도에 그린 단지 영역의 넓이로 견줍니다.",
    ],
  },
  {
    title: "주변 환경",
    lines: ["가장 가까운 초등학교 · 중학교 · 공원 · 버스정류장 · 편의점 · 병원까지의 거리"],
  },
  {
    title: "단지 유형",
    lines: ["전국을 종류마다 닮은 것끼리 8개 무리로 묶고, 무리에서 두드러진 특징으로 이름을 붙였습니다."],
  },
];

/** 지금 단지에서 떨어진 직선거리. 0.1km 안쪽은 "0km" 로 보이므로 "바로 옆" 으로 적는다. */
function formatKm(km) {
  if (km === undefined || km === null) return "";
  return Number(km) < 0.1 ? " · 바로 옆" : ` · ${km}km`;
}

/** "2025-01" → "2025년 1월 이후 ". 값이 없으면 빈 글자. */
function formatWindow(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(value || "");
  return match ? `${match[1]}년 ${Number(match[2])}월 이후 ` : "";
}

const boxStyle = {
  position: "relative",
  marginTop: "0.5rem",
  padding: "0.55rem 0.7rem",
  border: `1px solid ${colors.line}`,
  borderRadius: "10px",
  background: colors.raised,
};

const headStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.5rem",
  flexWrap: "wrap",
};

const titleStyle = { fontSize: "0.8rem", fontWeight: 600, color: colors.textSoft };

const titleWrapStyle = { display: "inline-flex", alignItems: "center", gap: "0.35rem" };

// 보이는 원(18px)은 작게, 누르는 칸(28px)은 넉넉히 둔다 — 폰에서 손가락으로 누르기 쉽게.
// 칸이 넓어도 제목 줄 높이가 늘지 않게 위아래로 음수 여백을 준다.
const infoButtonStyle = {
  width: "1.75rem",
  height: "1.75rem",
  margin: "-0.3rem -0.3rem -0.3rem -0.2rem",
  padding: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  border: "none",
  background: "transparent",
  cursor: "pointer",
};

const infoDotStyle = {
  width: "1.15rem",
  height: "1.15rem",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  border: `1px solid ${colors.line}`,
  borderRadius: "999px",
  background: "transparent",
  color: colors.textSoft,
  fontSize: "0.7rem",
  fontWeight: 700,
  fontStyle: "italic",
  fontFamily: "Georgia, serif",
  lineHeight: 1,
  boxSizing: "border-box",
};

const infoDotOnStyle = { background: colors.accentSolid, borderColor: colors.accentSolid, color: "#ffffff" };

const infoPopStyle = {
  position: "absolute",
  top: "2rem",
  left: "0.5rem",
  right: "0.5rem",
  maxWidth: "320px",
  zIndex: 20,
  padding: "0.6rem 0.7rem 0.55rem",
  border: `1px solid ${colors.line}`,
  borderRadius: "10px",
  background: colors.raisedSolid, // 뒤의 목록이 비치면 글자가 두 겹으로 보인다
  boxShadow: "0 10px 28px rgba(0, 0, 0, 0.35)",
  boxSizing: "border-box",
};

const infoHeadStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" };
const infoTitleStyle = { fontSize: "0.82rem", fontWeight: 700, color: colors.text };
const infoCloseStyle = {
  width: "1.6rem",
  height: "1.6rem",
  padding: 0,
  border: "none",
  background: "transparent",
  color: colors.textSoft,
  fontSize: "1.05rem",
  lineHeight: 1,
  cursor: "pointer",
};
const infoGroupStyle = { marginTop: "0.45rem" };
const infoGroupTitleStyle = { fontSize: "0.72rem", fontWeight: 600, color: colors.accent };
const infoListStyle = { margin: "0.15rem 0 0", paddingLeft: "1rem" };
const infoLineStyle = { fontSize: "0.76rem", color: colors.textSoft, lineHeight: 1.5 };
const infoNoteStyle = {
  margin: "0.55rem 0 0",
  paddingTop: "0.45rem",
  borderTop: `1px solid ${colors.line}`,
  fontSize: "0.72rem",
  color: colors.textFaint,
  lineHeight: 1.45,
};

const rangeStyle = { fontSize: "0.72rem", color: colors.textFaint, whiteSpace: "nowrap" };

const typeStyle = { margin: "0.4rem 0 0", fontSize: "0.76rem", color: colors.textFaint };
const typeValueStyle = { marginLeft: "0.3rem", color: colors.accent, fontWeight: 600 };

const listStyle = { margin: "0.35rem 0 0", padding: 0, display: "flex", flexDirection: "column", gap: "0.3rem" };

const rowStyle = {
  width: "100%",
  display: "flex",
  flexDirection: "column",
  gap: "0.1rem",
  padding: "0.45rem 0.55rem",
  border: `1px solid ${colors.line}`,
  borderRadius: "8px",
  background: "rgba(11, 20, 36, 0.18)",
  color: colors.text,
  fontFamily: "inherit",
  textAlign: "left",
  cursor: "pointer",
  boxSizing: "border-box",
  minWidth: 0,
};

const rowTopStyle = { display: "flex", alignItems: "baseline", gap: "0.5rem", minWidth: 0 };

const nameStyle = {
  flex: "1 1 auto",
  minWidth: 0,
  fontSize: "0.86rem",
  fontWeight: 600,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const priceStyle = {
  flex: "0 0 auto",
  fontSize: "0.8rem",
  color: colors.text,
  fontVariantNumeric: "tabular-nums",
};

const placeStyle = {
  fontSize: "0.74rem",
  color: colors.textFaint,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

// 이유가 다섯 칸으로 늘면 폰에서 두 줄이 된다 — 낱말 가운데("초 / 등학교")에서 끊기지 않게 keep-all,
// 그래도 넘치는 긴 낱말은 anywhere 로 줄을 바꾼다(가로 넘침 방지).
const reasonStyle = {
  fontSize: "0.74rem",
  color: colors.textSoft,
  lineHeight: 1.45,
  wordBreak: "keep-all",
  overflowWrap: "anywhere",
};

const noteStyle = { margin: "0.45rem 0 0", fontSize: "0.8rem", color: colors.textSoft, lineHeight: 1.5 };

const footStyle = { margin: "0.45rem 0 0", fontSize: "0.72rem", color: colors.textFaint, lineHeight: 1.45 };
