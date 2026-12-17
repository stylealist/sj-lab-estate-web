import React from "react";
import { colors } from "../theme";
import { formatDistance, formatDuration, ROUTE_ORDER_TEXT } from "../visitRoute";
import { formatPlanDate } from "./VisitPlans";

// 차 · 걷기 순서, 직선 버튼은 없앴다(2026-12-17 사용자 요청 — 길찾기 카드와 같은 순서)
const MODES = [
  { id: "car", icon: "🚗", label: "차" },
  { id: "walk", icon: "🚶", label: "걷기" },
  // 자전거(2026-12-17) — 길찾기 카드와 같다. OpenStreetMap 자전거 길이라 TMAP 키와 따로 본다
  { id: "bike", icon: "🚲", label: "자전거", bike: true },
];
const MODE_VERB = { walk: "걸어서", car: "차로", bike: "자전거로" };

/**
 * 같은 날 임장 동선 카드(2026-12-16 사용자 요청: "같은 날 동선 짜기").
 *
 * <p>지도에는 번호 핀과 선만 그리고, **순서 · 단지 사이 거리 · 합계**는 이 카드가 글로
 * 적는다. 지도만 보면 "몇 km 걸어야 하나" 를 알 수 없고, 글만 보면 어디가 어딘지 모른다.
 *
 * <ul>
 *   <li>**걷기 · 차 · 직선**을 고른다(같은 날 사용자 요청: "외부 길찾기 서비스를 넣어서").
 *       걷기 · 차는 TMAP 이 찾은 실제 길의 거리와 걸리는 시간이다. 서버에 길찾기 키가 없으면
 *       버튼 없이 직선만 보인다.</li>
 *   <li>길을 못 찾은 구간은 **그 구간만** 직선으로 적고 그렇다고 밝힌다.</li>
 *   <li>단지 이름을 누르면 그 단지를 연다(지도 핀을 누른 것과 같다).</li>
 *   <li>좌표를 아직 못 받은 단지는 지도에 올릴 수 없어 따로 적는다(조용히 빠지면 "한 곳을
 *       잊었다" 로 읽힌다).</li>
 * </ul>
 */
export default function RouteCard({
  route,
  left,
  isPhone,
  roadReady,
  bikeReady = false,
  mode = "line",
  road,
  onModeChange,
  onSelectStop,
  onClose,
}) {
  if (!route) return null;
  const { stops, missing, totalM, orderBy, date } = route;
  const many = stops.length >= 2;
  const roadState = (road && road.status) || "idle";
  const data = roadState === "ok" ? road.data : null;
  const legs = (data && data.legs) || [];
  const legOf = (index) => legs.find((leg) => leg.to_index === index) || null;
  const failedLegs = legs.filter((leg) => !leg.ok).length;

  // 위쪽 요약 줄 — 방법과 받아 온 상태에 따라 바뀐다
  let summary = "";
  if (many) {
    if (data && failedLegs === 0) {
      summary = ` · ${MODE_VERB[mode]} ${formatDistance(data.total_distance_m)} · 약 ${formatDuration(
        data.total_time_s
      )}`;
    } else if (roadState === "loading") {
      summary = " · 길을 찾는 중…";
    } else {
      summary = ` · 직선 합계 ${formatDistance(totalM)}`;
    }
    summary += ` · ${ROUTE_ORDER_TEXT[orderBy]}`;
  }

  // 택시비는 모든 구간에 값이 있을 때만 합쳐 적는다(일부만 더하면 적게 보인다)
  const taxiLegs = legs.filter((leg) => leg.ok && Number(leg.taxi_fare) > 0);
  const taxiTotal =
    mode === "car" && data && taxiLegs.length === legs.length && legs.length > 0
      ? taxiLegs.reduce((sum, leg) => sum + Number(leg.taxi_fare), 0)
      : 0;

  let foot = "거리는 직선거리입니다. 실제로 걷거나 차로 가는 길은 이보다 깁니다.";
  // 받는 중에도 직선 문구로 바뀌지 않게 한다(곧 실제 길이 온다)
  if (data || roadState === "loading") {
    foot = "TMAP 길찾기로 찾은 길입니다. 시간은 지금 계산한 값이라 임장 날과 다를 수 있습니다.";
  }

  return (
    <section
      style={
        isPhone
          ? cardPhoneStyle
          : {
              ...cardStyle,
              left: `calc(${left}px + 0.75rem)`,
              /* 오른쪽 아래 확대 · 축소 버튼을 덮지 않게 남은 폭에 맞춰 줄인다(768px 에서 겹쳤다) */
              width: `min(320px, calc(100% - ${left}px - 4.5rem))`,
            }
      }
      aria-label="임장 동선"
      aria-busy={roadState === "loading"}
    >
      <div style={headStyle}>
        <div style={{ minWidth: 0 }}>
          <div style={titleStyle}>
            <span aria-hidden="true">🗺️</span> {formatPlanDate(date)} 임장 동선
          </div>
          <div style={subStyle}>
            {stops.length}곳{summary}
          </div>
        </div>
        <button type="button" style={closeStyle} onClick={onClose} aria-label="동선 닫기">
          ✕
        </button>
      </div>

      {(roadReady || bikeReady) && many && (
        <div style={modeRowStyle} role="group" aria-label="이동 방법">
          {MODES.filter((item) => (item.bike ? bikeReady : roadReady)).map((item) => {
            const on = item.id === mode;
            return (
              <button
                key={item.id}
                type="button"
                style={on ? modeOnStyle : modeStyle}
                aria-pressed={on}
                onClick={() => onModeChange && onModeChange(item.id)}
              >
                <span aria-hidden="true">{item.icon}</span> {item.label}
              </button>
            );
          })}
        </div>
      )}

      <ol style={listStyle}>
        {stops.map((stop, index) => {
          const leg = index > 0 ? legOf(index) : null;
          let legText = null;
          let legWarn = false;
          if (index > 0) {
            if (leg && leg.ok) {
              legText = `${MODE_VERB[mode]} ${formatDuration(leg.time_s)} · ${formatDistance(leg.distance_m)}`;
            } else if (roadState === "loading") {
              // 받는 중에는 직선 거리를 적지 않는다 — 곧 바뀔 숫자가 비쳤다 사라진다
              legText = "길을 찾는 중…";
            } else if (leg && !leg.ok) {
              legText = `직선 ${formatDistance(stop.legM)} · 길을 찾지 못했습니다`;
              legWarn = true;
            } else {
              legText = formatDistance(stop.legM);
            }
          }
          return (
            <li key={stop.plan_id} style={itemStyle}>
              {legText !== null && (
                <span style={legWarn ? legWarnStyle : legStyle}>
                  <span aria-hidden="true">↓</span> {legText}
                </span>
              )}
              <span style={stopRowStyle}>
                <span style={badgeStyle}>{stop.order}</span>
                {stop.plan_time ? <b style={timeStyle}>{stop.plan_time}</b> : null}
                <button
                  type="button"
                  style={nameStyle}
                  onClick={() => onSelectStop(stop)}
                  title={`${stop.apt_nm || stop.apt_seq} 열기`}
                >
                  {stop.apt_nm || stop.apt_seq}
                  {stop.umd_nm ? <span style={umdStyle}>{stop.umd_nm}</span> : null}
                </button>
              </span>
            </li>
          );
        })}
      </ol>

      {roadState === "error" && (
        <p style={missingStyle} role="status">
          길찾기를 하지 못해 직선거리로 보여 드립니다. {road.message}
        </p>
      )}
      {data && failedLegs > 0 && (
        <p style={missingStyle} role="status">
          {failedLegs}구간은 길을 찾지 못해 직선으로 이었습니다. 그래서 위 합계도 직선거리입니다.
        </p>
      )}
      {taxiTotal > 0 && (
        <p style={taxiStyle}>택시로 가면 약 {taxiTotal.toLocaleString("ko-KR")}원입니다(TMAP 예상 요금).</p>
      )}
      {missing.length > 0 && (
        <p style={missingStyle}>
          좌표가 없어 지도에 올리지 못한 곳:{" "}
          {missing.map((row) => row.apt_nm || row.apt_seq).join(", ")}
        </p>
      )}
      <p style={footStyle}>{foot}</p>
    </section>
  );
}

// ── 스타일 ─────────────────────────────────────────────────────────────────

/*
  큰 화면에서는 **지도 왼쪽 아래**, 패널 바로 오른쪽에 둔다. 오른쪽 아래에는 확대·축소
  버튼이 있다. 폰에서는 화면 아래에 폭을 꽉 채워 두고 높이를 제한한다(지도를 다 가리지 않게).
*/
const cardBase = {
  position: "absolute",
  bottom: "0.75rem",
  // 패널(5)보다 아래 — 폰에서 패널을 펴면 그 아래로 숨는다
  zIndex: 4,
  boxSizing: "border-box",
  padding: "0.7rem 0.8rem 0.6rem",
  borderRadius: "12px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.surfaceSolid,
  boxShadow: colors.shadow,
  display: "flex",
  flexDirection: "column",
  gap: "0.45rem",
  overflowY: "auto",
  transition: "left 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
};
const cardStyle = { ...cardBase, width: "320px", maxHeight: "calc(100% - 6rem)" };
const cardPhoneStyle = { ...cardBase, left: "0.6rem", right: "0.6rem", bottom: "0.6rem", maxHeight: "42%" };

const headStyle = { display: "flex", alignItems: "flex-start", gap: "0.5rem" };
const titleStyle = { fontSize: "0.92rem", fontWeight: 700, color: colors.text };
const subStyle = { marginTop: "0.1rem", fontSize: "0.74rem", color: colors.textSoft, lineHeight: 1.4 };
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

const listStyle = { listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "0.15rem" };
const itemStyle = { display: "flex", flexDirection: "column", gap: "0.15rem", minWidth: 0 };
const legStyle = {
  marginLeft: "0.35rem",
  paddingLeft: "0.85rem",
  borderLeft: `2px dashed ${colors.accentSolid}`,
  fontSize: "0.72rem",
  color: colors.textFaint,
  lineHeight: 1.6,
};
const stopRowStyle = { display: "flex", alignItems: "center", gap: "0.4rem", minWidth: 0 };
const badgeStyle = {
  flexShrink: 0,
  width: "22px",
  height: "22px",
  borderRadius: "999px",
  background: colors.accentSolid,
  border: "2px solid #fff",
  boxSizing: "border-box",
  color: "#fff",
  fontSize: "0.72rem",
  fontWeight: 700,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
};
const timeStyle = { flexShrink: 0, fontSize: "0.78rem", color: colors.accent, fontVariantNumeric: "tabular-nums" };
const nameStyle = {
  minWidth: 0,
  border: "none",
  background: "transparent",
  padding: 0,
  color: colors.text,
  fontSize: "0.84rem",
  fontWeight: 600,
  fontFamily: "inherit",
  textAlign: "left",
  cursor: "pointer",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
const umdStyle = { marginLeft: "0.35rem", fontSize: "0.72rem", fontWeight: 400, color: colors.textFaint };
const missingStyle = { margin: 0, fontSize: "0.72rem", color: colors.warn, lineHeight: 1.45 };
const modeRowStyle = { display: "flex", gap: "0.3rem" };
const modeStyle = {
  flex: "1 1 0",
  minWidth: 0,
  padding: "0.3rem 0.4rem",
  borderRadius: "999px",
  border: `1px solid ${colors.line}`,
  background: "transparent",
  color: colors.textSoft,
  fontSize: "0.76rem",
  fontWeight: 600,
  fontFamily: "inherit",
  cursor: "pointer",
  whiteSpace: "nowrap",
};
const modeOnStyle = {
  ...modeStyle,
  border: `1px solid ${colors.accentSolid}`,
  background: colors.accentSolid,
  color: "#fff",
};
const legWarnStyle = {
  marginLeft: "0.35rem",
  paddingLeft: "0.85rem",
  borderLeft: `2px dashed ${colors.warn}`,
  fontSize: "0.72rem",
  color: colors.warn,
  lineHeight: 1.6,
};
const taxiStyle = { margin: 0, fontSize: "0.72rem", color: colors.textSoft, lineHeight: 1.45 };
const footStyle = { margin: 0, fontSize: "0.68rem", color: colors.textFaint, lineHeight: 1.45 };
