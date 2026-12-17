import React from "react";
import { createPortal } from "react-dom";
import { colors } from "../theme";
import { sheetBody, sheetFoot, sheetFrame, sheetHead } from "../sheetLayout";
import { distanceM, formatDistance, formatDuration } from "../visitRoute";
import { RIDE_COLORS, RIDE_ICON } from "../rideKinds";
import RouteEndIcon from "./RouteEndIcon";

/*
  길 자세히 보기(2026-12-17 사용자 요청: "길찾기 내역을 자세하게 볼 수 있는 팝업이나 모달").
  카드는 지도를 가리지 않게 짧게 두고, 어디서 타서 몇 정거장 가고 어디서 갈아타는지는 이 창에서 본다.

  - 대중교통: 출발 → 걷기 → 탄 구간(타는 곳 · 내리는 곳 · 정거장 수 · 시간) → 갈아타기 → … → 도착.
    경로가 여럿이면 위에서 바꿔 본다(카드의 선택과 함께 바뀐다). 기차 · 고속버스는 출발 · 도착 시각과
    요금 · 다음 편을 적는다.
  - 차 · 걷기: TMAP 갈림길 안내(`guide`)를 차례로 적는다. 자전거는 안내 글이 없어 거리 · 시간만 적는다.
  - 출발지에서 첫 정류장 · 마지막 정류장에서 도착지까지 걷는 시간은 원천이 주지 않아 직선거리로 어림한다
    (분당 80m, 화면에 "어림" 이라고 적는다).

  `document.body` 로 내보낸다 — 지도 위 카드 안에 두면 패널 transform 에 갇힌다(비교 창과 같은 이유).
*/

const WALK_M_PER_MIN = 80;

function clock(minutesFromNow) {
  const at = new Date(Date.now() + minutesFromNow * 60000);
  return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

function placeName(place) {
  if (!place) return "";
  return place.current ? "내 위치" : place.name || "지도에서 고른 곳";
}

function walkGuess(a, b) {
  if (!a || !b) return null;
  const m = distanceM(a, b);
  if (!Number.isFinite(m) || m < 30) return null;
  return { m, min: Math.max(1, Math.round(m / WALK_M_PER_MIN)) };
}

const MODE_NAME = { car: "차", walk: "걷기", bike: "자전거" };

export default function DirectionsDetail({ route, mode, isPhone, paths, index, onPick, leg, links, onClose }) {
  React.useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const isTransit = mode === "transit";
  const path = isTransit ? paths[index] || paths[0] : null;
  const origin = route.origin;
  const dest = route.dest;

  let big = "";
  let sub = "";
  if (path) {
    big = `약 ${formatDuration(Number(path.time_min) * 60)}`;
    const arrive = path.intercity
      ? `${path.next_day ? "내일 " : ""}${path.arrive_at} 도착`
      : `지금 출발하면 ${clock(Number(path.time_min))} 도착`;
    const fare = Number(path.fare) > 0 ? ` · ${Number(path.fare).toLocaleString("ko-KR")}원` : "";
    const transfers = path.transfers > 0 ? ` · 환승 ${path.transfers}번` : " · 환승 없음";
    sub = `${arrive}${fare}${transfers}`;
  } else if (leg) {
    big = `약 ${formatDuration(leg.time_s)}`;
    const taxi = mode === "car" && Number(leg.taxi_fare) > 0 ? ` · 택시 약 ${Number(leg.taxi_fare).toLocaleString("ko-KR")}원` : "";
    sub = `${MODE_NAME[mode] || ""} ${formatDistance(leg.distance_m)} · 지금 출발하면 ${clock(Number(leg.time_s) / 60)} 도착${taxi}`;
  }

  const steps = [];
  if (path) {
    const rides = path.rides || [];
    const first = rides[0];
    const firstWalk = first && walkGuess(origin, { lon: first.from_lon, lat: first.from_lat });
    if (firstWalk) steps.push({ type: "walk", text: `${first.from_name}까지 걷기`, min: firstWalk.min, m: firstWalk.m, guess: true });
    rides.forEach((ride, j) => {
      if (j > 0) {
        const prev = rides[j - 1];
        const sameName = prev.to_name && prev.to_name === ride.from_name;
        steps.push({
          type: "transfer",
          text: sameName ? `${ride.from_name}에서 갈아타기` : `${prev.to_name} → ${ride.from_name} 갈아타기`,
          min: ride.walk_min || null,
        });
      }
      steps.push({ type: "ride", ride });
    });
    const last = rides[rides.length - 1];
    const lastWalk = last && walkGuess({ lon: last.to_lon, lat: last.to_lat }, dest);
    if (lastWalk) steps.push({ type: "walk", text: `${placeName(dest)}까지 걷기`, min: lastWalk.min, m: lastWalk.m, guess: true });
  }
  const guide = !isTransit && leg && Array.isArray(leg.guide) ? leg.guide : [];

  return createPortal(
    <div
      style={backStyle}
      role="dialog"
      aria-modal="true"
      aria-label="길 자세히 보기"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div style={isPhone ? sheetPhoneStyle : sheetStyle}>
        <div style={topStyle}>
          <div style={headStyle}>
            <span aria-hidden="true">🧭</span> 길 자세히 보기
            <button type="button" style={closeStyle} onClick={onClose} aria-label="닫기">
              ✕
            </button>
          </div>
          <div style={endsLineStyle}>
            <span style={endNameStyle}>{placeName(origin)}</span>
            <span aria-hidden="true" style={arrowStyle}>→</span>
            <span style={endNameStyle}>{placeName(dest)}</span>
          </div>
          {isTransit && paths.length > 1 && (
            <div style={tabRowStyle} role="tablist" aria-label="경로 고르기">
              {paths.map((item, i) => {
                const on = item === path;
                return (
                  <button
                    key={i}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    style={on ? tabOnStyle : tabStyle}
                    onClick={() => onPick && onPick(i)}
                  >
                    경로 {i + 1} · 약 {formatDuration(Number(item.time_min) * 60)}
                  </button>
                );
              })}
            </div>
          )}
          <div style={summaryStyle}>
            <span style={bigStyle}>{big}</span>
            <span style={subStyle}>{sub}</span>
          </div>
        </div>

        <div style={bodyStyle}>
          {path && (
            <ol style={timelineStyle}>
              <li style={rowStyle}>
                <span style={railColStyle}>
                  <RouteEndIcon role="origin" size={22} />
                  <span style={{ ...railLineStyle, borderLeftStyle: "dotted" }} aria-hidden="true" />
                </span>
                <div style={rowBodyStyle}>
                  <span style={captionStyle}>출발</span>
                  <span style={stopNameStyle}>{placeName(origin)}</span>
                </div>
              </li>
              {steps.map((step, i) => (
                <Step key={i} step={step} />
              ))}
              <li style={rowStyle}>
                <span style={railColStyle}>
                  <RouteEndIcon role="dest" size={22} />
                </span>
                <div style={rowBodyStyle}>
                  <span style={captionStyle}>도착</span>
                  <span style={stopNameStyle}>{placeName(dest)}</span>
                </div>
              </li>
            </ol>
          )}
          {!isTransit && leg && guide.length > 0 && (
            <ol style={guideListStyle}>
              {guide.map((line, i) => (
                <li key={i} style={guideItemStyle}>
                  <span style={guideNoStyle}>{i + 1}</span>
                  <span>{line}</span>
                </li>
              ))}
            </ol>
          )}
          {!isTransit && leg && guide.length === 0 && (
            <p style={noteStyle}>
              {mode === "bike"
                ? "자전거 길은 갈림길 안내를 주지 않습니다. 지도에 그린 선을 따라가시면 됩니다."
                : "이 길은 갈림길 안내가 없습니다. 지도에 그린 선을 따라가시면 됩니다."}
            </p>
          )}
          <p style={noteStyle}>
            {path
              ? "걷는 시간에 어림이라고 적힌 것은 직선거리로 잰 값입니다. 정거장 수와 탄 시간은 길찾기 정보에서 왔습니다."
              : mode === "bike"
              ? "자전거 길은 OpenStreetMap 자료로 찾았습니다(© OpenStreetMap 기여자)."
              : "시간과 안내는 TMAP 이 지금 계산한 값입니다."}
            {path && path.intercity ? " 기차 · 고속버스 시각은 국토교통부 시각표입니다. 표는 따로 예매하셔야 합니다." : ""}
          </p>
        </div>

        {links && (
          <div style={footStyle}>
            <span style={footLabelStyle}>다른 지도로 보기</span>
            <a style={footLinkStyle} href={links.kakao} target="_blank" rel="noopener noreferrer">
              카카오맵 ↗
            </a>
            <a style={footLinkStyle} href={links.naver} target="_blank" rel="noopener noreferrer">
              네이버지도 ↗
            </a>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

function Step({ step }) {
  if (step.type === "walk" || step.type === "transfer") {
    const time = step.min ? `${step.guess ? "어림 " : ""}약 ${step.min}분` : "";
    const dist = step.m ? ` · 직선 ${formatDistance(step.m)}` : "";
    return (
      <li style={rowStyle}>
        <span style={railColStyle}>
          <span style={walkDotStyle} aria-hidden="true">
            {step.type === "walk" ? "🚶" : "↪"}
          </span>
          <span style={{ ...railLineStyle, borderLeftStyle: "dotted" }} aria-hidden="true" />
        </span>
        <div style={rowBodyStyle}>
          <span style={walkTextStyle}>{step.text}</span>
          {time || dist ? <span style={metaStyle}>{`${time}${dist}`}</span> : null}
        </div>
      </li>
    );
  }
  const ride = step.ride;
  const color = RIDE_COLORS[ride.kind] || RIDE_COLORS.bus;
  const meta = [];
  if (ride.dep_time) meta.push(`${ride.dep_time} 출발 → ${ride.arr_time} 도착`);
  if (ride.stop_count) meta.push(`${ride.stop_count}정거장`);
  if (ride.time_min) meta.push(`약 ${formatDuration(Number(ride.time_min) * 60)}`);
  if (Number(ride.charge) > 0) meta.push(`${Number(ride.charge).toLocaleString("ko-KR")}원`);
  return (
    <li style={rowStyle}>
      <span style={railColStyle}>
        <span style={{ ...rideDotStyle, borderColor: color }} aria-hidden="true" />
        <span style={{ ...railLineStyle, borderLeftColor: color, borderLeftWidth: "4px" }} aria-hidden="true" />
      </span>
      <div style={rowBodyStyle}>
        <span style={rideHeadStyle}>
          <span style={{ ...badgeStyle, background: color }}>
            <span aria-hidden="true">{RIDE_ICON[ride.kind] || RIDE_ICON.bus}</span> {ride.route_nm || "노선"}
          </span>
          <span style={stopNameStyle}>{ride.from_name}에서 타기</span>
        </span>
        {meta.length > 0 && <span style={metaStyle}>{meta.join(" · ")}</span>}
        {Array.isArray(ride.also) && ride.also.length > 0 && <span style={metaStyle}>같은 길: {ride.also.join(", ")}</span>}
        {Array.isArray(ride.later) && ride.later.length > 0 && <span style={metaStyle}>다음 편: {ride.later.join(", ")}</span>}
        <span style={alightStyle}>{ride.to_name}에서 내리기</span>
      </div>
    </li>
  );
}

// ── 스타일 — 출발 · 도착 고르기 창과 같은 틀 ────────────────────────────────

const backStyle = {
  position: "fixed",
  inset: 0,
  zIndex: 1050,
  background: "rgba(4, 9, 20, 0.62)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "1rem",
};
const sheetStyle = sheetFrame({
  width: "min(520px, 94vw)",
  maxHeight: "88vh",
  boxSizing: "border-box",
  borderRadius: "16px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.surfaceSolid,
  boxShadow: colors.shadow,
});
// 폰에서는 화면을 거의 채운다 — 작은 창에 긴 경로를 넣으면 스크롤만 길어진다
const sheetPhoneStyle = { ...sheetStyle, width: "100%", maxHeight: "92vh" };
const topStyle = sheetHead("1.1rem");
const bodyStyle = sheetBody("1.1rem");
const footStyle = {
  ...sheetFoot("1.1rem"),
  display: "flex",
  alignItems: "center",
  gap: "0.75rem",
  flexWrap: "wrap",
  fontSize: "0.74rem",
};
const footLabelStyle = { color: colors.textFaint, marginRight: "auto" };
const footLinkStyle = { color: colors.accent, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" };

const headStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.5rem",
  fontSize: "1rem",
  fontWeight: 700,
  color: colors.text,
  marginBottom: "0.5rem",
};
const closeStyle = {
  marginLeft: "auto",
  flexShrink: 0,
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textFaint,
  borderRadius: "999px",
  width: "26px",
  height: "26px",
  fontSize: "0.76rem",
  fontFamily: "inherit",
  cursor: "pointer",
};
const endsLineStyle = {
  display: "flex",
  alignItems: "baseline",
  gap: "0.35rem",
  flexWrap: "wrap",
  fontSize: "0.82rem",
  color: colors.textSoft,
  marginBottom: "0.6rem",
  overflowWrap: "anywhere",
};
const endNameStyle = { fontWeight: 600, color: colors.text };
const arrowStyle = { color: colors.textFaint };
const tabRowStyle = { display: "flex", gap: "0.35rem", flexWrap: "wrap", marginBottom: "0.6rem" };
const tabStyle = {
  border: `1px solid ${colors.line}`,
  background: colors.raised,
  color: colors.textSoft,
  borderRadius: "999px",
  padding: "0.3rem 0.65rem",
  fontSize: "0.72rem",
  fontFamily: "inherit",
  cursor: "pointer",
  whiteSpace: "nowrap",
};
const tabOnStyle = { ...tabStyle, background: colors.accentSoft, border: `1px solid ${colors.accentSolid}`, color: colors.text, fontWeight: 700 };
const summaryStyle = { display: "flex", alignItems: "baseline", gap: "0.5rem", flexWrap: "wrap" };
const bigStyle = { fontSize: "1.35rem", fontWeight: 800, color: colors.text, fontVariantNumeric: "tabular-nums" };
const subStyle = { fontSize: "0.78rem", color: colors.textSoft, overflowWrap: "anywhere" };

const timelineStyle = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" };
const rowStyle = { display: "flex", gap: "0.7rem", minHeight: "2.6rem" };
const railColStyle = { width: "22px", flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center" };
const railLineStyle = {
  flex: 1,
  minHeight: "0.9rem",
  width: 0,
  borderLeft: `2px solid ${colors.lineStrong}`,
  margin: "2px 0",
};
const rowBodyStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "0.2rem",
  paddingBottom: "0.75rem",
  minWidth: 0,
  flex: 1,
};
const captionStyle = { fontSize: "0.68rem", color: colors.textFaint };
const stopNameStyle = { fontSize: "0.86rem", fontWeight: 600, color: colors.text, overflowWrap: "anywhere" };
const walkDotStyle = { fontSize: "0.9rem", lineHeight: "22px", height: "22px" };
const walkTextStyle = { fontSize: "0.8rem", color: colors.textSoft, lineHeight: "22px", overflowWrap: "anywhere" };
const rideDotStyle = {
  width: "14px",
  height: "14px",
  marginTop: "4px",
  borderRadius: "999px",
  border: "4px solid",
  background: "#ffffff",
  boxSizing: "border-box",
};
const rideHeadStyle = { display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" };
const badgeStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.2rem",
  padding: "0.15rem 0.5rem",
  borderRadius: "999px",
  color: "#ffffff",
  fontSize: "0.74rem",
  fontWeight: 700,
  whiteSpace: "nowrap",
};
const metaStyle = { fontSize: "0.74rem", color: colors.textSoft, lineHeight: 1.45, overflowWrap: "anywhere" };
const alightStyle = { fontSize: "0.8rem", color: colors.text, fontWeight: 600, marginTop: "0.15rem", overflowWrap: "anywhere" };
const noteStyle = { margin: "0.6rem 0 0", fontSize: "0.7rem", color: colors.textFaint, lineHeight: 1.5 };
const guideListStyle = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "0.45rem" };
const guideItemStyle = { display: "flex", gap: "0.55rem", fontSize: "0.82rem", color: colors.text, lineHeight: 1.45, overflowWrap: "anywhere" };
const guideNoStyle = {
  flexShrink: 0,
  width: "1.4rem",
  height: "1.4rem",
  borderRadius: "999px",
  background: colors.raised,
  color: colors.textSoft,
  fontSize: "0.7rem",
  fontWeight: 700,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
};
