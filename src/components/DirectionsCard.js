import React from "react";
import { colors } from "../theme";
import { formatDistance, formatDuration } from "../visitRoute";
import RouteEndIcon from "./RouteEndIcon";
import { mapLinks } from "../transitRoute";
import { RIDE_COLORS, RIDE_ICON } from "../rideKinds";
import DirectionsDetail from "./DirectionsDetail";

// 지도 선(EstateMap)이 여기서 가져다 쓴다 — 값은 rideKinds.js 한 곳에 있다
export { RIDE_COLORS };

// 순서는 대중교통 · 차 · 걷기, 직선 버튼은 없앴다(2026-12-17 사용자 요청). 길찾기 키가 없을 때
// 직선으로 잇는 것은 버튼이 아니라 대비 동작으로만 남는다(mode "line").
const MODES = [
  // 대중교통(2026-12-17)은 키가 없어도 보인다 — 그때는 카카오맵 · 네이버지도로 넘긴다
  { id: "transit", icon: "🚌", label: "대중교통" },
  { id: "car", icon: "🚗", label: "차", road: true },
  { id: "walk", icon: "🚶", label: "걷기", road: true },
  // 자전거(2026-12-17 사용자 요청: "걷기 오른쪽에"). TMAP 이 아니라 OpenStreetMap 자전거 길이라 키가 필요 없다
  { id: "bike", icon: "🚲", label: "자전거", bike: true },
];
const MODE_VERB = { walk: "걸어서", car: "차로", bike: "자전거로", line: "직선" };

const ENDS = [
  { role: "origin", label: "출발", empty: "어디서 출발하나요?" },
  { role: "dest", label: "도착", empty: "어디로 가나요?" },
];

/**
 * 길찾기 카드(2026-12-16). 출발 → 도착 두 곳 사이의 걷기 · 차 길을 보여 준다.
 *
 * <p>임장 동선 카드(`RouteCard.js`)와 자리 · 바탕이 같고, 길도 같은 훅(`useRoadRoute`)으로 받는다.
 * 다른 점은 <b>두 끝을 사람이 바꾸는 화면</b>이라는 것이다 — 출발 · 도착 줄마다 바꾸기 버튼이 있고,
 * 가운데 ⇅ 로 서로 바꾸며, 지도 오른쪽 클릭(폰은 길게 누르기)으로도 정한다(2026-12-16 사용자 요청).
 * 한쪽만 정해졌으면 나머지 줄이 "어디서 출발하나요?" 처럼 비어 있고 그 줄을 눌러 고른다.
 *
 * <p>위쪽에는 <b>걸리는 시간을 크게</b> 적는다(길찾기에서 가장 먼저 보는 값). 거리 · 택시 요금은
 * 그 아래 작게 적는다.
 */
/*
  경로 한 줄의 덧말 — 환승 횟수와 요금(2026-12-17). 요금은 카카오 답에만 있고, 카카오도 일부 경로는
  요금을 비워 보낸다. 비면 적지 않는다(0원으로 보이면 틀린 정보다).
*/
function transitMeta(path) {
  // 기차 · 고속버스 경로는 몇 번 갈아타는지보다 "언제 도착하는지" 가 먼저다(지금 떠나면 기다림까지 넣은 시각)
  const head = path.intercity
    ? `${path.next_day ? "내일 " : ""}${path.arrive_at} 도착`
    : path.transfers > 0
    ? `환승 ${path.transfers}번`
    : "환승 없음";
  const fare = Number(path.fare);
  return fare > 0 ? `${head} · ${fare.toLocaleString("ko-KR")}원` : head;
}

// 기차 · 고속버스 구간은 출발 시각을 노선 이름 옆에 붙인다(그 편을 타야 하므로)
function rideLabel(ride) {
  return ride.dep_time ? `${ride.route_nm || "노선"} ${ride.dep_time}` : ride.route_nm || "노선";
}

function rideStops(ride) {
  if (!ride.dep_time) return `${ride.from_name} → ${ride.to_name}`;
  const later = Array.isArray(ride.later) && ride.later.length > 0 ? ` (다음 편 ${ride.later.join(", ")})` : "";
  return `${ride.from_name} ${ride.dep_time} → ${ride.to_name} ${ride.arr_time}${later}`;
}

export default function DirectionsCard({
  route,
  left,
  isPhone,
  roadReady,
  bikeReady = false,
  mode = "line",
  road,
  onModeChange,
  onChangeEnd,
  onSwap,
  onSelectStop,
  // 대중교통(2026-12-17) — transit 은 `{status, data, message}`(transitRoute.js)
  transitReady = false,
  transit,
  transitIndex = 0,
  onTransitPick,
  // 폰에서 접어 둔 상태 — 시간 · 거리와 걷기/차 버튼만 한 덩어리로 보인다(2026-12-17)
  collapsed = false,
  onToggleCollapsed,
  onClose,
}) {
  // 자세히 보기 창(2026-12-17). 길찾기를 새로 열면(at) 닫는다
  const [detailOpen, setDetailOpen] = React.useState(false);
  const routeAt = route ? route.at : null;
  React.useEffect(() => setDetailOpen(false), [routeAt]);
  if (!route) return null;
  const both = Boolean(route.origin && route.dest);
  const roadState = (road && road.status) || "idle";
  const data = roadState === "ok" ? road.data : null;
  const leg = data && data.legs && data.legs[0];
  const legOk = Boolean(leg && leg.ok);
  const stopOf = (role) => route.stops.find((stop) => stop.role === role) || null;

  // 위쪽 큰 숫자 — 방법과 받아 온 상태에 따라 바뀐다
  let big = null;
  let small = "";
  let warn = "";
  let note = "";
  const isTransit = mode === "transit";
  const transitState = (transit && transit.status) || "idle";
  const transitData = transitState === "ok" ? transit.data : null;
  const transitPaths = (transitData && transitData.ok && transitData.paths) || [];
  const transitPath = transitPaths[transitIndex] || transitPaths[0] || null;
  if (both && isTransit) {
    if (transitPath) {
      big = `약 ${formatDuration(Number(transitPath.time_min) * 60)}`;
      small = transitMeta(transitPath);
      // 먼 거리(직선 60km 넘음)는 기차 · 고속버스 시각표로 길을 더한다(2026-12-17). 그것마저 못 찾았으면
      // 기차 · 고속버스가 없는 길만 나온 것이라 다른 지도에서 함께 보게 한다
      if (transitPath.intercity) {
        note = transitPath.legs_estimated
          ? "역까지 가는 시간은 어림입니다. 기차 · 고속버스 구간은 두 곳을 곧게 이어 그렸습니다."
          : "기차 · 고속버스 구간은 두 곳을 곧게 이어 그렸습니다. 표는 따로 예매하셔야 합니다.";
      } else if (transitData.far && !transitData.intercity) {
        note = "먼 거리라 기차 · 고속버스가 들어간 길은 빠져 있습니다. 아래 카카오맵 · 네이버지도에서 함께 보세요.";
      }
    } else if (transitReady && transitState === "loading") {
      big = "길을 찾는 중…";
    } else {
      big = formatDistance(route.totalM);
      small = "직선거리";
      if (!transitReady) note = "대중교통 길은 아래 카카오맵 · 네이버지도에서 보실 수 있습니다.";
      else if (transitState === "error") warn = transit.message || "대중교통 길을 찾지 못했습니다.";
      else if (transitData && !transitData.ok) {
        const text = `${transitData.message || "대중교통 길을 찾지 못했습니다."} 아래 카카오맵 · 네이버지도에서 보실 수 있습니다.`;
        if (transitData.reason === "TOO_CLOSE") note = `${transitData.message} 위에서 걷기를 고르시면 됩니다.`;
        else if (transitData.reason === "OUT_OF_AREA" || transitData.reason === "NO_RESULT") note = text;
        else warn = text;
      }
    }
  } else if (both) {
    if (mode !== "line" && legOk) {
      big = `약 ${formatDuration(leg.time_s)}`;
      small = `${MODE_VERB[mode]} ${formatDistance(leg.distance_m)}`;
      if (mode === "car" && Number(leg.taxi_fare) > 0) {
        small += ` · 택시 약 ${Number(leg.taxi_fare).toLocaleString("ko-KR")}원`;
      }
    } else if (mode !== "line" && roadState === "loading") {
      big = "길을 찾는 중…";
    } else {
      big = formatDistance(route.totalM);
      small = "직선거리";
      if (mode !== "line" && roadState === "error") warn = `길찾기를 하지 못해 직선거리로 보여 드립니다. ${road.message || ""}`;
      if (mode !== "line" && data && !legOk) warn = "길을 찾지 못해 직선으로 이었습니다.";
    }
  }

  const isLoadingBig = isTransit ? transitReady && transitState === "loading" && !transitPath : roadState === "loading" && mode !== "line";
  // 두 끝이 다 있어야 접는다 — 한쪽이 비었으면 그 줄을 눌러 골라야 한다
  const folded = collapsed && both;
  const links = both ? mapLinks(route.origin, route.dest, mode === "line" ? "transit" : mode) : null;
  // 자세히 보기는 그릴 길이 있을 때만 — 대중교통은 고른 경로, 차 · 걷기 · 자전거는 받아 온 길
  const detailReady = both && (isTransit ? Boolean(transitPath) : mode !== "line" && legOk);

  return (
    <section
      style={
        isPhone
          ? folded
            ? cardPhoneFoldedStyle
            : cardPhoneStyle
          : {
              ...cardStyle,
              left: `calc(${left}px + 0.75rem)`,
              width: `min(340px, calc(100% - ${left}px - 4.5rem))`,
            }
      }
      aria-label="길찾기"
      aria-busy={roadState === "loading"}
    >
      <div style={headStyle}>
        {folded ? (
          /* 접었을 때는 제목 자리에 시간 · 거리를 바로 적는다(가장 먼저 보는 값) */
          <span style={foldSummaryStyle} role="status">
            <span aria-hidden="true">🧭</span>
            <span style={isLoadingBig ? foldBigLoadingStyle : foldBigStyle}>{big}</span>
            {small ? <span style={foldSmallStyle}>{small}</span> : null}
          </span>
        ) : (
          <span style={titleStyle}>
            <span aria-hidden="true">🧭</span> 길찾기
          </span>
        )}
        {both && onToggleCollapsed && (
          <button
            type="button"
            style={foldButtonStyle}
            onClick={onToggleCollapsed}
            aria-expanded={!folded}
            title={folded ? "출발 · 도착 보기" : "접어서 지도 넓게 보기"}
          >
            {folded ? "펼치기 ▴" : "접기 ▾"}
          </button>
        )}
        <button
          type="button"
          style={both && onToggleCollapsed ? { ...closeStyle, marginLeft: 0 } : closeStyle}
          onClick={onClose}
          aria-label="길찾기 닫기"
        >
          ✕
        </button>
      </div>

      {both && (
        <div style={segStyle} role="group" aria-label="이동 방법">
          {MODES.filter((item) => (!item.road || roadReady) && (!item.bike || bikeReady)).map((item) => {
            const on = item.id === mode;
            return (
              <button
                key={item.id}
                type="button"
                style={on ? segOnStyle : segItemStyle}
                aria-pressed={on}
                onClick={() => onModeChange && onModeChange(item.id)}
              >
                <span aria-hidden="true">{item.icon}</span> {item.label}
              </button>
            );
          })}
        </div>
      )}

      {both && !folded && (
        <div style={summaryStyle} role="status">
          <span style={isLoadingBig ? bigLoadingStyle : bigStyle}>{big}</span>
          {small ? <span style={smallStyle}>{small}</span> : null}
          {detailReady && (
            <button type="button" style={detailButtonStyle} onClick={() => setDetailOpen(true)}>
              자세히 보기 ›
            </button>
          )}
        </div>
      )}
      {warn && <p style={warnStyle}>{warn}</p>}
      {!folded && note && <p style={noteStyle}>{note}</p>}

      {/*
        대중교통 경로 목록(2026-12-17). 빠른 순서로 세 개까지, 누르면 지도에 그 경로를 그린다.
        고른 경로에는 어디서 타고 어디서 내리는지를 함께 적는다.
      */}
      {both && isTransit && !folded && transitPaths.length > 0 && (
        <div style={pathListStyle} role="list" aria-label="대중교통 경로">
          {transitPaths.map((path, index) => {
            const on = path === transitPath;
            return (
              <button
                key={index}
                type="button"
                role="listitem"
                style={on ? pathOnStyle : pathStyle}
                aria-pressed={on}
                onClick={() => onTransitPick && onTransitPick(index)}
              >
                <span style={pathTopStyle}>
                  <span style={pathTimeStyle}>약 {formatDuration(Number(path.time_min) * 60)}</span>
                  <span style={pathMetaStyle}>{transitMeta(path)}</span>
                </span>
                <span style={chipRowStyle}>
                  {path.rides.map((ride, j) => (
                    <React.Fragment key={j}>
                      {j > 0 && <span style={chipArrowStyle} aria-hidden="true">›</span>}
                      <span style={{ ...chipStyle, background: RIDE_COLORS[ride.kind] || RIDE_COLORS.bus }}>
                        <span aria-hidden="true">{RIDE_ICON[ride.kind] || RIDE_ICON.bus}</span> {rideLabel(ride)}
                        {ride.also && ride.also.length > 0 ? ` 외 ${ride.also.length}` : ""}
                      </span>
                    </React.Fragment>
                  ))}
                </span>
                {on && (
                  <span style={pathStopsStyle}>
                    {path.rides.map(rideStops).join(" · ")}
                    {path.rides
                      .filter((ride) => ride.also && ride.also.length > 0)
                      .map((ride) => ` · 같은 길: ${ride.also.join(", ")}`)
                      .join("")}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/*
        다른 지도로 넘기기(2026-12-17). 처음에는 큰 버튼 두 개였고 경로를 그리면 숨겼는데, 사용자 요청
        ("조그맣게 항시 있으면 좋겠어 · 이전에는 영역이 너무 컸어")으로 작은 글자 한 줄을 늘 둔다.
        고른 이동 방법 그대로 연다(대중교통 · 차 · 걷기 · 자전거).
      */}
      {links && !folded && (
        <div style={miniLinkRowStyle}>
          <span style={miniLinkLabelStyle}>다른 지도로 보기</span>
          <a style={miniLinkStyle} href={links.kakao} target="_blank" rel="noopener noreferrer">
            카카오맵 <span aria-hidden="true">↗</span>
          </a>
          <a style={miniLinkStyle} href={links.naver} target="_blank" rel="noopener noreferrer">
            네이버지도 <span aria-hidden="true">↗</span>
          </a>
        </div>
      )}

      {/*
        출발 · 도착 두 줄(2026-12-16 사용자 요청: "아이콘이 있던 세련된 UI 로"). 왼쪽 아이콘을
        세로 점선이 잇고, 오른쪽에 "출발" 같은 작은 머리말 · 이름 · 주소를 세 줄로 적는다.
      */}
      {!folded && (
      <div style={endsStyle}>
        {ENDS.map((end, index) => {
          const stop = stopOf(end.role);
          const place = end.role === "origin" ? route.origin : route.dest;
          const openable = Boolean(place && place.apt_seq && onSelectStop);
          return (
            <React.Fragment key={end.role}>
              {index === 1 && (
                <div style={middleRowStyle}>
                  <span style={middleRailStyle} aria-hidden="true" />
                  <span style={middleLineStyle} aria-hidden="true" />
                  {both && onSwap && (
                    <button
                      type="button"
                      style={swapStyle}
                      onClick={onSwap}
                      aria-label="출발과 도착 서로 바꾸기"
                      title="출발과 도착 서로 바꾸기"
                    >
                      ⇅
                    </button>
                  )}
                </div>
              )}
              <div style={endRowStyle}>
                <span style={iconColStyle}>
                  <RouteEndIcon role={end.role} size={26} />
                  {index === 0 && <span style={railStyle} aria-hidden="true" />}
                </span>
                {place ? (
                  <button
                    type="button"
                    style={openable ? placeButtonStyle : placeStaticStyle}
                    onClick={openable ? () => onSelectStop(stop) : undefined}
                    title={openable ? `${place.name} 열기` : undefined}
                    tabIndex={openable ? 0 : -1}
                  >
                    <span style={captionStyle}>{end.label}</span>
                    <span style={placeNameStyle}>
                      {place.current ? "내 위치" : place.name}
                      {openable ? <span style={openMarkStyle}> ›</span> : null}
                    </span>
                    {place.address && !place.current ? <span style={placeAddrStyle}>{place.address}</span> : null}
                  </button>
                ) : (
                  <button type="button" style={emptyStyle} onClick={() => onChangeEnd(end.role)}>
                    <span style={captionStyle}>{end.label}</span>
                    <span style={emptyTextStyle}>{end.empty}</span>
                  </button>
                )}
                {place && (
                  <button
                    type="button"
                    style={changeStyle}
                    onClick={() => onChangeEnd(end.role)}
                    aria-label={`${end.label} 바꾸기`}
                  >
                    바꾸기
                  </button>
                )}
              </div>
            </React.Fragment>
          );
        })}
      </div>

      )}

      {!folded && (
      <p style={footStyle}>
        {isPhone ? "지도를 길게 누르면" : "지도에서 오른쪽 클릭하면"} 그 자리를 출발 · 도착으로 정할 수 있습니다.
        {both && !isTransit && mode !== "line" && legOk
          ? mode === "bike"
            ? " 자전거 길은 OpenStreetMap 자료로 찾았습니다(© OpenStreetMap 기여자)."
            : " 시간은 TMAP 이 지금 계산한 값입니다."
          : ""}
        {both && isTransit && transitPath
          ? ` 버스 · 지하철 경로는 ${transitData && transitData.provider === "KAKAO" ? "카카오" : "서울시 환승경로"} 정보입니다.`
          : ""}
        {both && isTransit && transitPath && transitPath.intercity
          ? " 기차 · 고속버스 시각은 국토교통부 시각표(코레일 · SRT · 고속버스)입니다."
          : ""}
        {both && isTransit && transitPath && transitPath.rides.some((ride) => ride.shape_source === "rail")
          ? " 지하철 선로 © OpenStreetMap 기여자."
          : ""}
        {both && isTransit && transitPath && transitPath.rides.some((ride) => ride.shape_source === "road")
          ? " 일부 버스 길은 차가 다니는 길로 어림했습니다."
          : ""}
      </p>
      )}
      {detailOpen && detailReady && (
        <DirectionsDetail
          route={route}
          mode={mode}
          isPhone={isPhone}
          paths={transitPaths}
          index={transitPaths.indexOf(transitPath)}
          onPick={onTransitPick}
          leg={leg}
          links={links}
          onClose={() => setDetailOpen(false)}
        />
      )}
    </section>
  );
}

// ── 스타일 — 임장 동선 카드와 같은 바탕 · 자리 ────────────────────────────────

const cardBase = {
  position: "absolute",
  bottom: "0.75rem",
  zIndex: 4,
  boxSizing: "border-box",
  padding: "0.8rem 0.85rem 0.7rem",
  borderRadius: "14px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.surfaceSolid,
  boxShadow: colors.shadow,
  display: "flex",
  flexDirection: "column",
  gap: "0.6rem",
  overflowY: "auto",
  transition: "left 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
};
const cardStyle = { ...cardBase, maxHeight: "calc(100% - 6rem)" };
// 접었을 때 — 높이를 정하지 않고 내용(머리 한 줄 + 걷기/차)만큼만 차지한다
const foldSummaryStyle = { display: "flex", alignItems: "baseline", gap: "0.4rem", minWidth: 0, flex: 1, overflow: "hidden" };
const foldBigStyle = {
  fontSize: "1.15rem",
  fontWeight: 800,
  color: colors.text,
  whiteSpace: "nowrap",
  fontVariantNumeric: "tabular-nums",
};
const foldBigLoadingStyle = { ...foldBigStyle, fontSize: "0.88rem", fontWeight: 600, color: colors.textSoft };
const foldSmallStyle = {
  fontSize: "0.74rem",
  color: colors.textSoft,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  minWidth: 0,
};
const foldButtonStyle = {
  marginLeft: "auto",
  flexShrink: 0,
  padding: "0.25rem 0.6rem",
  borderRadius: "999px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.raised,
  color: colors.text,
  fontSize: "0.72rem",
  fontWeight: 600,
  fontFamily: "inherit",
  cursor: "pointer",
  whiteSpace: "nowrap",
};
const cardPhoneStyle = { ...cardBase, left: "0.6rem", right: "0.6rem", bottom: "0.6rem", maxHeight: "48%" };
const cardPhoneFoldedStyle = { ...cardPhoneStyle, maxHeight: "none" };

const headStyle = { display: "flex", alignItems: "center", gap: "0.5rem" };
const titleStyle = { fontSize: "0.92rem", fontWeight: 700, color: colors.text };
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

/* 이동 방법 — 한 덩어리로 붙은 세 칸(segmented) */
const segStyle = {
  display: "flex",
  padding: "3px",
  gap: "3px",
  borderRadius: "10px",
  background: "rgba(4, 9, 20, 0.28)",
  border: `1px solid ${colors.line}`,
};
const segItemStyle = {
  flex: 1,
  padding: "0.38rem 0",
  border: "none",
  borderRadius: "7px",
  background: "transparent",
  color: colors.textSoft,
  fontSize: "0.78rem",
  fontFamily: "inherit",
  cursor: "pointer",
};
const segOnStyle = {
  ...segItemStyle,
  background: colors.accentSolid,
  color: "#ffffff",
  fontWeight: 700,
  boxShadow: "0 2px 8px rgba(37, 99, 235, 0.35)",
};

const summaryStyle = {
  display: "flex",
  alignItems: "baseline",
  flexWrap: "wrap",
  gap: "0.2rem 0.6rem",
  padding: "0.55rem 0.7rem",
  borderRadius: "10px",
  background: colors.accentSoft,
  border: `1px solid rgba(124, 176, 245, 0.25)`,
};
const bigStyle = {
  fontSize: "1.35rem",
  fontWeight: 800,
  color: colors.text,
  letterSpacing: "-0.01em",
  fontVariantNumeric: "tabular-nums",
};
const bigLoadingStyle = { ...bigStyle, fontSize: "0.95rem", fontWeight: 600, color: colors.textSoft };
const smallStyle = { fontSize: "0.78rem", color: colors.textSoft, fontVariantNumeric: "tabular-nums" };
const warnStyle = { margin: 0, fontSize: "0.72rem", color: colors.warn, lineHeight: 1.45 };
const noteStyle = { margin: 0, fontSize: "0.72rem", color: colors.textSoft, lineHeight: 1.45 };

// 대중교통 경로 목록
const pathListStyle = { display: "grid", gap: "0.35rem" };
const pathStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: "0.3rem",
  width: "100%",
  boxSizing: "border-box",
  padding: "0.5rem 0.65rem",
  borderRadius: "11px",
  border: `1px solid ${colors.line}`,
  background: colors.raised,
  color: colors.text,
  fontFamily: "inherit",
  textAlign: "left",
  cursor: "pointer",
};
const pathOnStyle = { ...pathStyle, border: `1px solid ${colors.accent}`, background: colors.accentSoft };
const pathTopStyle = { display: "flex", alignItems: "baseline", gap: "0.45rem" };
const pathTimeStyle = { fontSize: "0.9rem", fontWeight: 800, fontVariantNumeric: "tabular-nums" };
const pathMetaStyle = { fontSize: "0.72rem", color: colors.textSoft };
const chipRowStyle = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.25rem" };
const chipStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.2rem",
  padding: "0.12rem 0.45rem",
  borderRadius: "999px",
  color: "#ffffff",
  fontSize: "0.7rem",
  fontWeight: 700,
  whiteSpace: "nowrap",
};
const chipArrowStyle = { fontSize: "0.75rem", color: colors.textFaint };
const pathStopsStyle = { fontSize: "0.7rem", color: colors.textSoft, lineHeight: 1.45, overflowWrap: "anywhere" };
// 다른 지도로 보기 — 작은 글자 한 줄(2026-12-17)
const miniLinkRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  flexWrap: "wrap",
  gap: "0.2rem 0.75rem",
  fontSize: "0.7rem",
};
const miniLinkLabelStyle = { color: colors.textFaint, marginRight: "auto" };
const miniLinkStyle = { color: colors.accent, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" };
const detailButtonStyle = {
  marginLeft: "auto",
  alignSelf: "center",
  border: `1px solid rgba(124, 176, 245, 0.45)`,
  background: "transparent",
  color: colors.accent,
  borderRadius: "999px",
  padding: "0.22rem 0.6rem",
  fontSize: "0.72rem",
  fontWeight: 700,
  fontFamily: "inherit",
  cursor: "pointer",
  whiteSpace: "nowrap",
};
const endsStyle = {
  display: "flex",
  flexDirection: "column",
  padding: "0.6rem 0.65rem",
  borderRadius: "11px",
  background: colors.raised,
  border: `1px solid ${colors.line}`,
};
const endRowStyle = { display: "flex", alignItems: "flex-start", gap: "0.6rem", minWidth: 0 };
/* 아이콘 칸 — 첫 줄 아이콘 아래로 점선을 내려 가운데 줄 · 둘째 줄 아이콘과 잇는다 */
const iconColStyle = {
  flexShrink: 0,
  alignSelf: "stretch",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  width: "26px",
};
const railStyle = { flex: 1, minHeight: "6px", marginTop: "3px", borderLeft: `2px dotted ${colors.lineStrong}` };
const middleRowStyle = { position: "relative", height: "16px" };
const middleRailStyle = { position: "absolute", left: "12px", top: 0, bottom: "-3px", borderLeft: `2px dotted ${colors.lineStrong}` };
const middleLineStyle = { position: "absolute", left: "2.2rem", right: "2.4rem", top: "50%", borderTop: `1px solid ${colors.line}` };
const swapStyle = {
  position: "absolute",
  right: "0.15rem",
  top: "50%",
  transform: "translateY(-50%)",
  width: "28px",
  height: "28px",
  borderRadius: "999px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.raisedSolid,
  color: colors.text,
  fontSize: "0.88rem",
  lineHeight: 1,
  fontFamily: "inherit",
  cursor: "pointer",
  boxShadow: colors.shadowSoft,
};
const placeStaticStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: "0.05rem",
  minWidth: 0,
  flex: 1,
  border: "none",
  background: "transparent",
  padding: 0,
  fontFamily: "inherit",
  textAlign: "left",
  cursor: "default",
};
const placeButtonStyle = { ...placeStaticStyle, cursor: "pointer" };
const captionStyle = { fontSize: "0.66rem", fontWeight: 600, color: colors.accent, letterSpacing: "0.03em" };
const placeNameStyle = {
  fontSize: "0.86rem",
  fontWeight: 700,
  color: colors.text,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  maxWidth: "100%",
};
const openMarkStyle = { color: colors.textFaint, fontWeight: 400 };
const placeAddrStyle = {
  fontSize: "0.7rem",
  color: colors.textFaint,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  maxWidth: "100%",
};
const emptyStyle = {
  ...placeStaticStyle,
  padding: "0.1rem 0",
  cursor: "pointer",
};
const emptyTextStyle = {
  fontSize: "0.84rem",
  color: colors.textFaint,
  borderBottom: `1px dashed ${colors.lineStrong}`,
  paddingBottom: "0.1rem",
};
const changeStyle = {
  flexShrink: 0,
  alignSelf: "center",
  padding: "0.25rem 0.6rem",
  borderRadius: "999px",
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textSoft,
  fontSize: "0.72rem",
  fontFamily: "inherit",
  cursor: "pointer",
};
const footStyle = { margin: 0, fontSize: "0.68rem", color: colors.textFaint, lineHeight: 1.45 };
