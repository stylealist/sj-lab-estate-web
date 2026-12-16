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
 * <p>창 위쪽에 **출발지 줄과 도착지 줄이 함께** 있다(2026-12-17 사용자 요청: "출발지(옆에 지금
 * 내 위치에서 출발 버튼), 도착지 이런 식으로"). 종전에는 한 번에 한쪽만 보여 줘서 반대쪽이
 * 무엇인지 제목 글로만 알 수 있었다. `role` 이 지금 찾는 줄이고, 그 줄만 글을 넣는 칸이 된다.
 * 다른 줄을 누르면 `onRoleChange` 로 그 줄을 찾는다. 출발지 줄 옆이 **내 위치**, 도착지 줄 옆이
 * **⇅ 바꾸기**다. 반대쪽 끝은 장소를 찾을 때 그 근처를 먼저 보여 주는 기준점이 된다.
 *
 * <p>세 가지로 고른다. **지금 내 위치**(임장 현장에서 폰으로) · **장소 검색**(역 · 주소 · 건물 이름,
 * TMAP 장소 검색) · **최근 출발지**(이 브라우저에 다섯 곳). 검색은 글자를 칠 때마다가 아니라
 * **찾기를 누를 때만** 부른다 — 하루 무료 한도가 있다.
 *
 * <p>고르면 `onPick({ name, address, lon, lat, current })` 을 부르고 창을 닫는다. 길은 App 이
 * 임장 동선과 같은 길(카드 · 지도 선 · 걷기/차 전환)로 그린다.
 */
export default function DirectionsPicker({ role = "origin", origin, dest, onPick, onRoleChange, onSwap, onClose }) {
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
  const other = (isOrigin ? dest : origin) || null;

  // 찾는 줄이 바뀌면 앞 줄에서 찾던 글 · 결과를 지운다
  useEffect(() => {
    setQuery("");
    setState({ status: "idle", items: [], message: "" });
  }, [role]);

  const pickFor = (which, place) => {
    saveRecent(place);
    setRecent(readRecent());
    onPick(which, place);
  };
  const pick = (place) => pickFor(role, place);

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
        // 내 위치 버튼은 출발지 줄에 있다 — 도착지를 찾던 중에 눌러도 출발이 된다
        pickFor("origin", {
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

  const ends = [
    { role: "origin", label: "출발지", value: origin, empty: "어디서 출발하나요?" },
    { role: "dest", label: "도착지", value: dest, empty: "어디로 가나요?" },
  ];
  const loading = state.status === "loading";

  return createPortal(
    <div
      style={backStyle}
      role="dialog"
      aria-modal="true"
      aria-label="길찾기 출발 · 도착 고르기"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div style={sheetStyle}>
        <div style={topStyle}>
          <div style={headStyle}>
            <span aria-hidden="true">🧭</span> 길찾기
            <button type="button" style={closeStyle} onClick={onClose} aria-label="닫기">
              ✕
            </button>
          </div>

          {/* 출발지 · 도착지 두 줄 — 지금 찾는 줄만 글을 넣는 칸이다 */}
          <div style={endsStyle}>
            {ends.map((end, index) => {
              const active = end.role === role;
              return (
                <React.Fragment key={end.role}>
                  {index === 1 && <span style={railStyle} aria-hidden="true" />}
                  <div style={endRowStyle}>
                    <span style={endIconStyle}>
                      <RouteEndIcon role={end.role} size={26} />
                    </span>
                    <div style={endMainStyle}>
                      <span style={active ? endCaptionOnStyle : endCaptionStyle}>{end.label}</span>
                      {active ? (
                        <form style={fieldFormStyle} onSubmit={search} role="search">
                          <input
                            style={fieldInputStyle}
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            /* 폰(360px)에서는 칸이 좁아 찾기 버튼에 가리지 않을 만큼만 적는다 */
                            placeholder={end.value ? end.value.name : "역·주소·건물"}
                            aria-label={`${end.role === "origin" ? "출발" : "도착"} 찾기`}
                            maxLength={50}
                            enterKeyHint="search"
                            autoFocus
                          />
                          <button type="submit" style={fieldSearchStyle} disabled={loading} aria-label="찾기">
                            {loading ? "…" : "찾기"}
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          style={fieldIdleStyle}
                          onClick={() => onRoleChange && onRoleChange(end.role)}
                          aria-label={`${end.label} 바꾸기`}
                        >
                          <span style={end.value ? fieldValueStyle : fieldEmptyStyle}>
                            {end.value ? end.value.name : end.empty}
                          </span>
                        </button>
                      )}
                    </div>
                    {end.role === "origin" ? (
                      <button
                        type="button"
                        style={sideButtonStyle}
                        onClick={locate}
                        disabled={locating}
                        title="지금 내 위치에서 출발"
                        aria-label="지금 내 위치에서 출발"
                      >
                        <span style={sideIconStyle} aria-hidden="true">
                          ◎
                        </span>
                        <span>{locating ? "찾는 중" : "내 위치"}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        style={origin || dest ? sideButtonStyle : { ...sideButtonStyle, opacity: 0.45, cursor: "default" }}
                        onClick={() => onSwap && onSwap()}
                        disabled={!(origin || dest)}
                        title="출발 · 도착 서로 바꾸기"
                        aria-label="출발 · 도착 서로 바꾸기"
                      >
                        <span style={sideIconStyle} aria-hidden="true">
                          ⇅
                        </span>
                        <span>바꾸기</span>
                      </button>
                    )}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
          {locateError && (
            <p style={warnStyle} role="status">
              {locateError}
            </p>
          )}
        </div>

        {/* 이 칸만 스크롤한다 — 두 줄과 닫기 줄은 늘 보인다(sheetLayout.js) */}
        <div style={bodyStyle}>
          {state.message && (
            <p style={state.status === "error" ? warnStyle : { ...hint, margin: "0.2rem 0 0" }} role="status">
              {state.message}
            </p>
          )}

          {state.items.length > 0 && (
            <>
              <div style={sectionStyle}>{roleLabel}지로 고를 곳</div>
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
            </>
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

          <p style={{ ...hint, margin: "0.9rem 0 0" }}>
            {other && other.name
              ? `${other.name} 근처부터 찾아 드립니다. `
              : ""}
            지도에서 오른쪽 클릭(폰은 길게 누르기)으로도 고를 수 있습니다.
          </p>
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
  marginBottom: "0.75rem",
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
const endsStyle = {
  position: "relative",
  display: "grid",
  gap: "0.45rem",
  padding: "0.7rem",
  borderRadius: "13px",
  border: `1px solid ${colors.line}`,
  background: colors.raised,
};
// 두 아이콘을 잇는 점선 — 출발에서 도착으로 이어진다는 표시
const railStyle = {
  position: "absolute",
  left: "calc(0.7rem + 12px)",
  top: "calc(0.7rem + 50px)",
  height: "calc(100% - 1.4rem - 78px)",
  borderLeft: `2px dotted ${colors.lineStrong}`,
};
const endRowStyle = { display: "flex", alignItems: "flex-end", gap: "0.5rem", minWidth: 0 };
const endIconStyle = { flexShrink: 0, height: "40px", display: "flex", alignItems: "center" };
const endMainStyle = { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.2rem" };
const endCaptionStyle = { fontSize: "0.7rem", fontWeight: 600, color: colors.textFaint, paddingLeft: "0.15rem" };
const endCaptionOnStyle = { ...endCaptionStyle, color: colors.accent };
const fieldFormStyle = { display: "flex", minWidth: 0, position: "relative" };
/* 글자가 테두리에 붙지 않게 안쪽 여백을 준다(2026-12-16 사용자 지적: "placeholder 가 너무 왼쪽에 딱 붙어 있어") */
const fieldInputStyle = {
  ...input,
  flex: 1,
  minWidth: 0,
  height: "40px",
  padding: "0 3.4rem 0 0.8rem",
  borderRadius: "10px",
  border: `1px solid ${colors.accent}`,
};
// 찾기 버튼은 칸 안 오른쪽 끝에 붙인다 — 줄마다 옆 버튼(내 위치 · 바꾸기)이 있어 자리가 좁다
const fieldSearchStyle = {
  ...primaryButton,
  position: "absolute",
  right: "4px",
  top: "4px",
  height: "32px",
  padding: "0 0.7rem",
  borderRadius: "8px",
  fontSize: "0.78rem",
  justifyContent: "center",
};
const fieldIdleStyle = {
  display: "flex",
  alignItems: "center",
  height: "40px",
  width: "100%",
  boxSizing: "border-box",
  padding: "0 0.8rem",
  borderRadius: "10px",
  border: `1px solid ${colors.line}`,
  background: colors.surfaceSolid,
  fontFamily: "inherit",
  textAlign: "left",
  cursor: "pointer",
  minWidth: 0,
};
const fieldValueStyle = {
  fontSize: "0.86rem",
  fontWeight: 600,
  color: colors.text,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};
const fieldEmptyStyle = { ...fieldValueStyle, fontWeight: 400, color: colors.textFaint };
const sideButtonStyle = {
  flexShrink: 0,
  width: "58px",
  height: "40px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "1px",
  borderRadius: "10px",
  border: `1px solid rgba(124, 176, 245, 0.45)`,
  background: colors.accentSoft,
  color: colors.text,
  fontSize: "0.66rem",
  fontWeight: 600,
  fontFamily: "inherit",
  cursor: "pointer",
  whiteSpace: "nowrap",
};
const sideIconStyle = { fontSize: "0.9rem", lineHeight: 1, color: colors.accent };
const warnStyle = { margin: "0.5rem 0 0", fontSize: "0.76rem", color: colors.warn, lineHeight: 1.45 };
const listStyle = { listStyle: "none", margin: "0.6rem 0 0", padding: 0, display: "grid", gap: "0.3rem" };
const sectionStyle = { marginTop: "0.3rem", fontSize: "0.74rem", fontWeight: 700, color: colors.textSoft };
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
