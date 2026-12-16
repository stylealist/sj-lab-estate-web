import React from "react";

/*
  길찾기 출발 · 도착 아이콘(2026-12-16 사용자 요청: "출발 도착 UI 가 너무 투박해 아이콘이 있던
  세련된 UI 로", "선의 색을 사이트의 색채와 어울리는 색으로").

  색은 사이트 것만 쓴다 — 헤더 · 카드의 남색(`#1b3159`), 강조 파랑(`#2563eb`), 밝은 파랑
  (`#7cb0f5`). 초록을 새로 들이지 않는다. 대신 **모양으로** 가른다.
    - 출발: 남색 바탕에 밝은 파랑 고리(여기서 시작하는 점)
    - 도착: 파랑 바탕에 흰 깃발(여기가 끝)
  카드 · 지도 · 오른쪽 클릭 메뉴 · 고르기 창이 모두 이 한 파일의 그림을 쓴다.
*/
export const ROUTE_NAVY = "#1b3159";
export const ROUTE_BLUE = "#2563eb";
export const ROUTE_SKY = "#7cb0f5";

/** 동그란 배지 안의 그림(24×24 좌표). 출발은 고리, 도착은 깃발. */
function glyph(role) {
  if (role === "origin") {
    return (
      `<circle cx="12" cy="12" r="6.2" fill="none" stroke="${ROUTE_SKY}" stroke-width="2.6"/>` +
      `<circle cx="12" cy="12" r="2.3" fill="#ffffff"/>`
    );
  }
  return (
    `<path d="M8.6 6.2v12.2" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round"/>` +
    `<path d="M9.4 6.6h7.4l-1.9 2.7 1.9 2.7H9.4z" fill="#ffffff"/>`
  );
}

function badgeSvg(role) {
  const fill = role === "origin" ? ROUTE_NAVY : ROUTE_BLUE;
  return (
    `<circle cx="12" cy="12" r="11" fill="${fill}" stroke="rgba(255,255,255,0.92)" stroke-width="1.6"/>` +
    glyph(role)
  );
}

/** 카드 · 메뉴 · 창에 쓰는 동그란 배지. */
export default function RouteEndIcon({ role = "origin", size = 24, style }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      style={{ flexShrink: 0, display: "block", filter: "drop-shadow(0 2px 4px rgba(4, 9, 20, 0.35))", ...style }}
      // 그림 문자열을 지도와 함께 쓰려고 한 곳에서 만든다(손으로 두 벌 그리면 어긋난다)
      dangerouslySetInnerHTML={{ __html: badgeSvg(role) }}
    />
  );
}

/*
  지도 표시(OpenLayers Icon 용 SVG). 위에 "배지 + 출발/도착" 이름표가 뜨고, 꼬리가 아래의
  점을 가리킨다. 기준점(anchor)은 아래 점의 가운데다 — `ROUTE_MARKER_ANCHOR`.
  지도 레이어(12)가 단지 말풍선(10)보다 위라 이름표가 가려지지 않는다.
*/
const MARKER_W = 78;
const MARKER_H = 56;
export const ROUTE_MARKER_ANCHOR = [MARKER_W / 2, 47];
export const ROUTE_MARKER_SIZE = [MARKER_W, MARKER_H];

export function routeMarkerSvg(role) {
  const origin = role === "origin";
  const tagFill = origin ? ROUTE_NAVY : ROUTE_BLUE;
  const dotFill = origin ? ROUTE_SKY : ROUTE_BLUE;
  const label = origin ? "출발" : "도착";
  const cx = MARKER_W / 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${MARKER_W}" height="${MARKER_H}" viewBox="0 0 ${MARKER_W} ${MARKER_H}">` +
    `<defs><filter id="s" x="-20%" y="-20%" width="140%" height="160%">` +
    `<feDropShadow dx="0" dy="1.5" stdDeviation="1.6" flood-color="#040914" flood-opacity="0.45"/></filter></defs>` +
    `<g filter="url(#s)">` +
    // 이름표(알약 모양) + 꼬리
    `<path d="M15 2h48a13 13 0 0 1 0 26H${cx + 6}l-6 7-6-7H15a13 13 0 0 1 0-26z" fill="${tagFill}" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>` +
    // 왼쪽 동그란 아이콘 자리(24×24 그림을 0.8배로)
    `<g transform="translate(6.4 5.4) scale(0.8)">` +
    `<circle cx="12" cy="12" r="11" fill="${origin ? "rgba(124,176,245,0.16)" : "rgba(255,255,255,0.16)"}"/>` +
    glyph(role) +
    `</g>` +
    `<text x="31" y="20" font-family="'Pretendard','Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif" font-size="12.5" font-weight="700" fill="#ffffff" letter-spacing="0.3">${label}</text>` +
    // 실제 자리 — 흰 테두리 점
    `<circle cx="${cx}" cy="47" r="5.6" fill="${dotFill}" stroke="#ffffff" stroke-width="2.6"/>` +
    `</g></svg>`
  );
}
