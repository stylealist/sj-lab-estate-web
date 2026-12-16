import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { searchRoutePlaces } from "../api";
import { colors, ghostButton, hint, input, primaryButton } from "../theme";
import { sheetBody, sheetFoot, sheetFrame, sheetHead } from "../sheetLayout";
import RouteEndIcon from "./RouteEndIcon";

const RECENT_KEY = "sjlab.estate.routeOrigins";
const RECENT_MAX = 5;

/** 최근에 쓴 출발지(이 브라우저에만 남는다). 집 · 회사처럼 늘 같은 곳에서 나가는 일이 많다. */
function readRecent() {
  try {
    const list = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(list) ? list.filter((p) => p && Number.isFinite(p.lon) && Number.isFinite(p.lat)) : [];
  } catch (e) {
    return [];
  }
}

function saveRecent(place) {
  // 내 위치는 그때그때 달라 남기지 않는다
  if (!place || place.current) return;
  try {
    const rest = readRecent().filter((p) => !(p.name === place.name && p.address === place.address));
    const next = [{ name: place.name, address: place.address, lon: place.lon, lat: place.lat }, ...rest];
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next.slice(0, RECENT_MAX)));
  } catch (e) {
    // 저장이 막힌 브라우저(사생활 보호 모드 등) — 고르는 일은 그대로 된다
  }
}

function forgetRecent(place) {
  try {
    const next = readRecent().filter((p) => !(p.name === place.name && p.address === place.address));
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch (e) {
    // 위와 같다
  }
}

/**
 * 길찾기의 출발 · 도착 고르기(2026-12-16 사용자 요청: "길찾기 기능을 넣어줄 수 있어?").
 *
 * <p>`role` 이 `origin` 이면 출발을, `dest` 면 도착을 고른다. `target` 은 **반대쪽 끝**이다 —
 * 제목에 적고, 장소를 찾을 때 그 근처를 먼저 보여 주는 기준점이 된다.
 *
 * <p>세 가지로 고른다. **지금 내 위치**(임장 현장에서 폰으로) · **장소 검색**(역 · 주소 · 건물 이름,
 * TMAP 장소 검색) · **최근 출발지**(이 브라우저에 다섯 곳). 검색은 글자를 칠 때마다가 아니라
 * **찾기를 누를 때만** 부른다 — 하루 무료 한도가 있다.
 *
 * <p>고르면 `onPick({ name, address, lon, lat, current })` 을 부르고 창을 닫는다. 길은 App 이
 * 임장 동선과 같은 길(카드 · 지도 선 · 걷기/차 전환)로 그린다.
 */
export default function DirectionsPicker({ role = "origin", target, onPick, onClose }) {
  const [query, setQuery] = useState("");
  const [state, setState] = useState({ status: "idle", items: [], message: "" });
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState("");
  const [recent, setRecent] = useState(readRecent);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const isOrigin = role !== "dest";
  const roleLabel = isOrigin ? "출발" : "도착";
  const other = target || null;

  const pick = (place) => {
    saveRecent(place);
    onPick(place);
  };

  const search = (event) => {
    if (event) event.preventDefault();
    const q = query.trim();
    if (q.length < 2) {
      setState({ status: "error", items: [], message: "두 글자 이상 입력해 주세요." });
      return;
    }
    setState({ status: "loading", items: [], message: "" });
    searchRoutePlaces(q, other ? other.lon : undefined, other ? other.lat : undefined)
      .then((res) => {
        const items = (res && res.items) || [];
        setState({
          status: items.length ? "ok" : "empty",
          items,
          message: items.length ? "" : `"${q}" 로 찾은 곳이 없습니다. 역 이름이나 주소로 다시 찾아 보세요.`,
        });
      })
      .catch((error) => {
        setState({
          status: "error",
          items: [],
          message: error.status === 401 ? "로그인이 풀렸습니다. 다시 로그인해 주세요." : error.message,
        });
      });
  };

  const locate = () => {
    setLocateError("");
    if (!navigator.geolocation) {
      setLocateError("이 브라우저는 위치를 알려 주지 않습니다. 장소를 찾아 골라 주세요.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        pick({
          name: "내 위치",
          address: "",
          lon: position.coords.longitude,
          lat: position.coords.latitude,
          current: true,
        });
      },
      (error) => {
        setLocating(false);
        setLocateError(
          error && error.code === 1
            ? "위치 권한이 꺼져 있습니다. 브라우저 주소창의 위치 권한을 켜거나 장소를 찾아 골라 주세요."
            : "지금 위치를 알 수 없습니다. 장소를 찾아 골라 주세요."
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  return createPortal(
    <div
      style={backStyle}
      role="dialog"
      aria-modal="true"
      aria-label={`${roleLabel} 고르기`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div style={sheetStyle}>
        <div style={topStyle}>
        <div style={headStyle}>
          <RouteEndIcon role={role} size={30} />
          <span style={titleBoxStyle}>
            <span style={roleCaptionStyle}>{roleLabel} 고르기</span>
            <span>{isOrigin ? "어디서 출발하나요?" : "어디로 가나요?"}</span>
          </span>
          <button type="button" style={closeStyle} onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </div>
        <p style={{ ...hint, margin: 0 }}>
          {other && other.name
            ? `${other.name}${isOrigin ? "까지" : "에서"} 가는 길을 걷기와 차로 보여 드립니다.`
            : "걷기와 차로 가는 길을 함께 보여 드립니다."}{" "}
          지도에서 오른쪽 클릭(폰은 길게 누르기)으로도 고를 수 있습니다.
        </p>
        </div>

        {/* 이 칸만 스크롤한다 — 창 머리와 닫기 줄은 늘 보인다(sheetLayout.js) */}
        <div style={bodyStyle}>

        <button type="button" style={locateStyle} onClick={locate} disabled={locating}>
          <span style={locateIconStyle} aria-hidden="true">
            ◎
          </span>
          {locating ? "위치를 찾는 중…" : isOrigin ? "지금 내 위치에서 출발" : "지금 내 위치로 도착"}
        </button>
        {locateError && (
          <p style={warnStyle} role="status">
            {locateError}
          </p>
        )}

        <div style={orStyle} aria-hidden="true">
          <span style={orLineStyle} />
          또는 찾기
          <span style={orLineStyle} />
        </div>

        <form style={formStyle} onSubmit={search} role="search">
          <input
            style={searchInputStyle}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="역 · 주소 · 건물 이름 (예: 강남역)"
            aria-label={`${roleLabel} 찾기`}
            maxLength={50}
            enterKeyHint="search"
          />
          <button type="submit" style={searchButtonStyle} disabled={state.status === "loading"}>
            {state.status === "loading" ? "찾는 중" : "찾기"}
          </button>
        </form>

        {state.message && (
          <p style={state.status === "error" ? warnStyle : { ...hint, margin: "0.5rem 0 0" }} role="status">
            {state.message}
          </p>
        )}

        {state.items.length > 0 && (
          <ul style={listStyle} aria-label="찾은 곳">
            {state.items.map((place, index) => (
              <li key={`${place.name}-${index}`}>
                <button type="button" style={placeStyle} onClick={() => pick(place)}>
                  <span style={placeNameStyle}>{place.name}</span>
                  {place.address ? <span style={placeAddrStyle}>{place.address}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        )}

        {state.items.length === 0 && recent.length > 0 && (
          <>
            <div style={sectionStyle}>최근에 고른 곳</div>
            <ul style={listStyle} aria-label="최근에 고른 곳">
              {recent.map((place) => (
                <li key={`${place.name}-${place.address}`} style={recentRowStyle}>
                  <button type="button" style={{ ...placeStyle, flex: 1 }} onClick={() => pick(place)}>
                    <span style={placeNameStyle}>{place.name}</span>
                    {place.address ? <span style={placeAddrStyle}>{place.address}</span> : null}
                  </button>
                  <button
                    type="button"
                    style={forgetStyle}
                    onClick={() => {
                      forgetRecent(place);
                      setRecent(readRecent());
                    }}
                    aria-label={`${place.name} 최근 목록에서 지우기`}
                    title="지우기"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        </div>

        <div style={footStyle}>
          <button type="button" style={ghostButton} onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── 스타일 (임장 계획 창과 같은 틀) ───────────────────────────────────────────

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
  width: "min(420px, 94vw)",
  maxHeight: "92vh",
  boxSizing: "border-box",
  borderRadius: "16px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.surfaceSolid,
  boxShadow: colors.shadow,
});
const topStyle = sheetHead("1.2rem");
const bodyStyle = sheetBody("1.2rem");

const headStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.6rem",
  fontSize: "1rem",
  fontWeight: 700,
  color: colors.text,
  marginBottom: "0.55rem",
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
const titleBoxStyle = { display: "flex", flexDirection: "column", minWidth: 0, lineHeight: 1.25 };
const roleCaptionStyle = { fontSize: "0.7rem", fontWeight: 600, color: colors.accent, letterSpacing: "0.02em" };
const locateStyle = {
  ...ghostButton,
  width: "100%",
  justifyContent: "center",
  gap: "0.45rem",
  padding: "0.68rem 0.8rem",
  borderRadius: "11px",
  fontSize: "0.86rem",
  fontWeight: 600,
  border: `1px solid rgba(124, 176, 245, 0.45)`,
  background: colors.accentSoft,
  color: colors.text,
};
const locateIconStyle = { fontSize: "1rem", lineHeight: 1, color: colors.accent };
const orStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.6rem",
  margin: "0.85rem 0 0.55rem",
  fontSize: "0.7rem",
  color: colors.textFaint,
};
const orLineStyle = { flex: 1, height: "1px", background: colors.line };
const formStyle = { display: "flex", gap: "0.4rem" };
/* 글자가 테두리에 붙지 않게 안쪽 여백을 준다(2026-12-16 사용자 지적: "placeholder 가 너무 왼쪽에 딱 붙어 있어") */
const searchInputStyle = {
  ...input,
  flex: 1,
  minWidth: 0,
  height: "40px",
  padding: "0 0.85rem",
  borderRadius: "11px",
};
const searchButtonStyle = {
  ...primaryButton,
  flexShrink: 0,
  height: "40px",
  padding: "0 1rem",
  borderRadius: "11px",
  justifyContent: "center",
};
const warnStyle = { margin: "0.5rem 0 0", fontSize: "0.76rem", color: colors.warn, lineHeight: 1.45 };
const listStyle = { listStyle: "none", margin: "0.6rem 0 0", padding: 0, display: "grid", gap: "0.3rem" };
const sectionStyle = { marginTop: "0.9rem", fontSize: "0.74rem", fontWeight: 700, color: colors.textSoft };
const recentRowStyle = { display: "flex", gap: "0.3rem", alignItems: "stretch" };
const placeStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: "0.15rem",
  width: "100%",
  boxSizing: "border-box",
  padding: "0.55rem 0.8rem",
  borderRadius: "11px",
  border: `1px solid ${colors.line}`,
  background: colors.raised,
  color: colors.text,
  fontFamily: "inherit",
  textAlign: "left",
  cursor: "pointer",
  minWidth: 0,
};
const placeNameStyle = { fontSize: "0.84rem", fontWeight: 600, overflowWrap: "anywhere" };
const placeAddrStyle = { fontSize: "0.72rem", color: colors.textFaint, overflowWrap: "anywhere" };
const forgetStyle = {
  flexShrink: 0,
  width: "34px",
  border: `1px solid ${colors.line}`,
  borderRadius: "11px",
  background: "transparent",
  color: colors.textFaint,
  fontFamily: "inherit",
  cursor: "pointer",
};
const footStyle = { ...sheetFoot("1.2rem"), display: "flex", justifyContent: "flex-end" };
