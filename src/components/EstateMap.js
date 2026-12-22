import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Map from "ol/Map";
import View from "ol/View";
import TileLayer from "ol/layer/Tile";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import XYZ from "ol/source/XYZ";
import GeoJSON from "ol/format/GeoJSON";
import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import LineString from "ol/geom/LineString";
import { containsExtent, createEmpty as createEmptyExtent, extend as extendExtent } from "ol/extent";
import { Circle as CircleStyle, Fill, Icon, Stroke, Style, Text } from "ol/style";
import { fromLonLat, toLonLat } from "ol/proj";
import { defaults as defaultControls } from "ol/control/defaults";
import {
  fetchRouteAddress,
  fetchComplexBoundary,
  fetchMapComplexes,
  fetchMapFacilities,
  fetchMapRegions,
  formatAreaShort,
  formatCount,
  formatManwon,
  formatManwonShort,
} from "../api";
import { pinMatchesFilter } from "./PinFilter";
import { FACILITY_KINDS } from "./FacilityLayers";
import FacilityStream from "./FacilityStream";
import { RIDE_COLORS } from "./DirectionsCard";

// 탄 구간 종류 — 기차(train) · 고속버스(express)는 먼 거리 경로에만 나온다(2026-12-17). 모르는 값은 버스 색이다
const RIDE_KINDS = new Set(["subway", "bus", "train", "express"]);
import RouteEndIcon, {
  ROUTE_MARKER_ANCHOR,
  ROUTE_MARKER_SIZE,
  ROUTE_NAVY,
  ROUTE_SKY,
  routeMarkerSvg,
} from "./RouteEndIcon";
import { colors, pill } from "../theme";
import useIsPhone from "../useIsPhone";

/**
 * 부동산 지도 — 호갱노노식 화면의 본체.
 *
 * <p><b>구성</b>: 배경 타일(VWorld) + 행정구역 경계(시도 → 시군구 → 읍면동) + 아파트 단지 핀.
 * 줌을 당기고 미는 것만으로 단계가 바뀌고, 각 지역에는 그 기간의 평균 거래가가 색과 라벨로 붙는다.
 *
 * <p><b>왜 경계와 핀을 함께 두는가</b>: 실거래 원천에 좌표가 없어 단지 핀은 좌표를 따로 모아야
 * 나온다(`estate.apt_complex`). 좌표가 모이기 전에도 "어디가 비싼가"는 경계 색으로 볼 수 있어야
 * 하므로 두 레이어를 겹쳐 두고, 핀은 준비되는 대로 그 위에 떠오르게 했다.
 *
 * <p><b>단계를 정하는 방법</b>: 줌으로 단계를, <b>지도 중심이 어느 지역 안에 있는지</b>로 대상
 * 코드를 정한다. 그래서 시도 경계는 보이지 않을 때도 들고 있다 — 다른 시도로 밀고 갔을 때
 * "지금 어디를 보고 있는지"를 그것으로 판단한다(서버에 역지오코딩을 묻지 않는다).
 *
 * <p><b>단지 상세는 이 지도가 아니라 왼쪽 패널에서 본다</b>(2026-10-21). 핀을 누르면
 * `onSelectComplex` 로 알리고, 지도는 그 단지의 핀을 강조하고 테두리를 그리는 일만 한다.
 * 2026-10-15 ~ 10-21 에는 지도 위에 팝업(Overlay)을 띄웠는데 창이 작아 월별 표가 읽히지 않았다
 * (그 코드는 `sj-lab/trash/2026-10-21/` 에 있다).
 *
 * <p>지도 라이브러리는 OpenLayers 다(지도 서비스 `sj-lab-mapservice` 와 같은 것).
 */

/** 줌에 따른 경계 단계. 호갱노노처럼 "당기면 더 자세히"가 되게 경계를 바꾼다. */
function levelForZoom(zoom) {
  if (zoom < 9.2) return "sido";
  if (zoom < 11.6) return "sgg";
  return "emd";
}

/** 이 줌보다 당기면 단지 핀을 받는다. 더 멀리서 받으면 라벨이 수천 개 겹친다. */
const PIN_ZOOM = 13;

/*
  처음 화면은 핀이 뜨는 선보다 한 단계 당긴다.

  13에 딱 붙여 두면 진입 직후 휠이 한 칸만 밀려도 줌이 12가 되고 단지가 통째로
  사라진다. 그때는 "데이터가 없다"로 읽힌다. 14에서 한 칸 밀리면 13이라 단지는 남는다.
*/
const INITIAL_ZOOM = PIN_ZOOM + 1;

/** 부동소수로 12.999 가 되는 경우를 핀이 있는 쪽으로 본다. */
const PIN_ZOOM_SLACK = 0.05;

/** 진입 직후 이 시간 동안은 핀이 사라지는 줌으로 내려가지 않게 되돌린다. */
const ENTRY_ZOOM_GUARD_MS = 1200;

function showsApartmentZoom(zoom) {
  return typeof zoom === "number" && zoom >= PIN_ZOOM - PIN_ZOOM_SLACK;
}

/** 토스트가 머무는 시간(ms). 한 문장을 읽고 버튼을 누를 수 있을 만큼은 둔다. */
const PIN_TOAST_MS = 5000;

/** 목록에서 단지를 골랐을 때 당겨 주는 배율. 핀이 뜨는 줌(PIN_ZOOM)보다 한 단계 더 당긴다 —
 *  단지 하나를 보려고 고른 것이므로 주변 단지까지 빽빽하게 보일 필요가 없다. */
const COMPLEX_FOCUS_ZOOM = 15;

/** 핀 1회 조회 상한(서버 상한 500과 맞춘다). */
const PIN_LIMIT = 300;
// "단지 불러오는 중" 을 띄우기까지 기다리는 시간(ms) — 이보다 빨리 끝나면 띄우지 않는다
const PIN_LOADING_DELAY_MS = 250;

/*
  주변시설 레이어를 그리기 시작하는 배율 — **아파트 핀과 같은 때 켠다**(2026-11-27 사용자 요청).

  처음에는 핀보다 한 단 더 들어가야(14.5) 켜지게 했는데, 핀은 보이는데 시설은 안 보이는 구간이
  생겨 "레이어가 안 켜진다" 로 읽혔다. 같은 배율로 맞추면 **보이기 시작하는 때가 하나**다.

  종류마다 300개 상한이 있고 **겹치는 글자는 `declutter` 가 정리**하므로, 이 배율에서도 화면이
  빽빽해지지는 않는다. 더 줄이면(시·도가 다 보이는 화면) 점 수천 개가 겹쳐 지도만 느려지므로
  핀과 같은 선에서 멈춘다.
*/
const FACILITY_ZOOM = PIN_ZOOM;

/** "핀 준비 안 됨"일 때 다시 물어보는 간격과 횟수(약 1분간 지켜본다). */
const PIN_RETRY_MS = 8000;
const PIN_RETRY_MAX = 8;

/**
 * OpenLayers 가 쓰는 최소 스타일.
 *
 * <p>이 저장소는 CSS 파일·로더를 들이지 않는 규칙이라 `ol/ol.css` 를 import 할 수 없다
 * (webpack 에 css 로더가 없다). 지도가 보이는 데 꼭 필요한 규칙만 옮겨 적어 한 번만 끼워 넣는다.
 * 지도 레이어 위치는 OpenLayers 가 인라인으로 넣으므로 여기에는 없다.
 */
const OL_BASE_CSS = `
.ol-viewport, .ol-unselectable { -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
.ol-viewport { touch-action: pan-x pan-y; }
.ol-viewport canvas { all: unset; overflow: hidden; }
/* 지도 기본 단추도 화면 톤(딥 네이비)에 맞춘다 — 흰 단추만 남으면 거기만 튄다. */
.ol-control { position: absolute; background-color: rgba(27,49,89,0.92); border: 1px solid rgba(148,178,232,0.22); border-radius: 10px; padding: 2px; box-shadow: 0 4px 14px rgba(4,9,20,0.34); }
.ol-control button { display: block; margin: 1px; padding: 0; width: 1.8em; height: 1.8em; font-size: 1rem; font-weight: 700; line-height: 1; color: rgba(226,232,240,0.78); background: transparent; border: none; border-radius: 7px; cursor: pointer; }
.ol-control button:hover { color: #f8fafc; background: rgba(148,178,232,0.2); }
/*
  확대·축소 단추는 **오른쪽 아래**다(2026-11-24 사용자 요청). 기본값인 왼쪽 위는 왼쪽 패널
  (380~420px)에 완전히 가려 패널을 접지 않으면 쓸 수 없었다. 왼쪽에 둘 것을 추가하지 말 것.

  **출처(ⓘ) 단추와 오른쪽 여백·칸 크기를 같게 맞춘다.** 종전에는 확대 단추가 0.7em, 출처가
  0.5em 이라 위아래로 어긋나 보였다(사용자 지적). 두 값을 따로 두지 말 것 —
  CSS 변수 --ol-right 하나로 묶어 두었다.
  (이 문자열 안에서는 역따옴표를 쓰지 말 것 — 템플릿 문자열이 여기서 닫혀 버린다.)
*/
.ol-control { --ol-right: 0.7em; }
.ol-zoom { top: auto; left: auto; right: var(--ol-right); bottom: 3.3em; }
.ol-attribution { right: var(--ol-right); bottom: 0.7em; text-align: right; max-width: calc(100% - 1.3em); display: flex; flex-flow: row-reverse; align-items: center; }
.ol-attribution ul { margin: 0; padding: 1px 0.5em; font-size: 11px; color: rgba(226,232,240,0.6); }
.ol-attribution li { display: inline; list-style: none; }
.ol-attribution.ol-collapsed ul { display: none; }
`;

let olCssInjected = false;

function ensureOlCss() {
  if (olCssInjected || typeof document === "undefined") return;
  const style = document.createElement("style");
  style.setAttribute("data-ol-base", "1");
  style.textContent = OL_BASE_CSS;
  document.head.appendChild(style);
  olCssInjected = true;
}

const geoJsonFormat = new GeoJSON({ dataProjection: "EPSG:4326", featureProjection: "EPSG:3857" });

function EstateMap({
  propertyType,
  fromYm,
  toYm,
  focusRequest,
  complexFocus,
  selectedAptSeq,
  onRegionChange,
  onSelectComplex,
  onPinStatus,
  onBoundaryArea,
  pinFilter,
  onPinCount,
  memberMarks,
  filterSlot,
  facilityKinds,
  onFacilityCounts,
  /*
    같은 날 임장 동선(2026-12-16). `{ stops, at }` — 돌 순서대로 번호 핀과 점선을 그리고
    그 범위가 다 보이게 지도를 맞춘다. `null` 이면 지운다.
  */
  visitRoute,
  routeRoad,
  /*
    지도에서 출발 · 도착 정하기(2026-12-16 사용자 요청: "마우스 우클릭으로 출발 도착을 정할 수
    있는 기능"). 켜져 있으면 오른쪽 클릭(폰은 길게 누르기)에 작은 메뉴를 띄우고, 고르면
    `onMapPick({ role: "origin" | "dest", place })` 를 부른다.
  */
  mapPickReady,
  onMapPick,
  // 동선을 화면에 맞출 때 비워 둘 가장자리(px, [위, 오른쪽, 아래, 왼쪽]) — 패널·카드를 피한다
  routePadding,
  // 헤더가 접히고 펴지는 동안이면 true — 그동안 그림판 크기를 묶어 둔다(아래 설명)
  frozen,
  // 지도 위 오른쪽 도구 묶음을 이만큼 아래에서 시작한다(폰에서 검색창 줄을 피한다)
  overlayTop,
}) {
  /*
    **폰에서는 오른쪽 도구 묶음을 검색창 아래로 내린다**(2026-12-03 사용자 지적:
    "단지명 검색과 배경지도 영역이 겹쳐서 나온다"). 둘 다 지도 위 같은 높이에 있어
    x 207~308 구간이 겹쳤다(실측).
  */
  const isPhone = useIsPhone();
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  // 그림판 높이가 바뀔 때 지도가 튀지 않게 하려고 **직전 높이**를 들고 있는다(아래 설명)
  const canvasHeightRef = useRef(null);
  // 단계별 경계를 각자 담아 둔다 — 보이지 않는 단계도 "지금 어디인가"를 판단하는 데 쓴다
  const sidoSourceRef = useRef(new VectorSource());
  const sggSourceRef = useRef(new VectorSource());
  const emdSourceRef = useRef(new VectorSource());
  const pinSourceRef = useRef(new VectorSource());
  const facilitySourceRef = useRef(new VectorSource());
  // 고른 단지의 테두리(연속지적도 필지). 한 번에 하나만 담는다 — 폴리곤이 무겁다
  const boundarySourceRef = useRef(new VectorSource());
  // 같은 날 임장 동선(번호 핀 + 점선). 한 번에 하루치만 담는다
  const routeSourceRef = useRef(new VectorSource());
  /*
    동선에 맞춰 지도를 옮겼는지. 지도가 막 뜬 뒤 잠깐은 줌이 핀 선 아래로 내려가면 처음 줌으로
    되돌리는데(아래 `keepEntryZoom`), 내 임장 노트에서 "동선 보기" 로 넘어오면 **지도가 뜨자마자**
    넓은 범위로 맞추므로 그 되돌림이 동선을 망가뜨린다. 동선이 옮긴 것이면 되돌리지 않는다.
  */
  const routeFitRef = useRef(false);
  // 마지막으로 지도를 맞춘 동선(`at`). 걷기 ↔ 차를 바꿀 때 다시 맞추지 않으려고 둔다
  const routeFitKeyRef = useRef("");
  // 핀 재시도 타이머(화면을 떠나면 끈다)
  const retryTimerRef = useRef(null);
  // 마지막으로 받은 핀 질의(종류·영역·기간)와 그때 받은 단지 키 — 같은 화면을 두 번 받지 않게 한다
  const pinQueryRef = useRef("");
  const pinQueryRetryRef = useRef(0);
  /** 지금 받고 있는 질의(같은 것을 또 부르지 않으려고 들고 있다). */
  const pinInFlightRef = useRef("");
  /* 지도가 화면에서 내려갔는지 — 늦게 온 핀 응답을 버릴 때만 본다 */
  const pinUnmountedRef = useRef(false);
  /** 받은 핀이 상한에 **잘렸는지**. 잘리지 않았으면 내 단지는 이미 다 들어 있다. */
  const pinTruncatedRef = useRef(false);
  /** 가장 최근 내 단지 목록(응답이 돌아온 순간의 값을 보려고 둔다). */
  const latestMarkedKeysRef = useRef("");
  const layersRef = useRef({});

  const [level, setLevel] = useState("emd");
  const [activeSido, setActiveSido] = useState("11");
  const [activeSgg, setActiveSgg] = useState("11680");
  const [bbox, setBbox] = useState(null);
  const [zoom, setZoom] = useState(INITIAL_ZOOM);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hovered, setHovered] = useState(null);
  /*
    **핀 옆에 붙는 메모 쪽지**(2026-11-25 사용자 지적: "지도에서 메모를 볼 수는 없는 거야?").

    처음에는 오른쪽 아래 설명 상자에 메모를 이어 붙였는데, 그 상자는 **지도 구석에 고정**이라
    왼쪽 핀을 가리키면 반대편 구석에 떠서 **있는 줄도 몰랐다.** 메모는 "이 핀의 것" 이므로
    핀 옆에 붙어야 한다.

    자리는 **마우스가 아니라 핀의 좌표**로 잡는다 — 커서를 따라다니면 글자가 흔들려 읽기 어렵다.
  */
  const [notePeek, setNotePeek] = useState(null);
  /*
    누른 주변시설(종류·이름·세부 항목과 **지도 좌표**).

    화면 위치가 아니라 **좌표**를 들고 있는 것이 핵심이다(2026-12-01). 처음에는 누른 순간의
    픽셀만 적어 두고 "지도가 움직이면 닫는" 식이었는데, 그 닫는 코드가 `pointermove` 에 있어
    **마우스를 1px만 움직여도 창이 사라졌다**(사용자 지적: "레이어 팝업이 바로 사라진다").
    이제 좌표를 들고 있다가 지도가 그려질 때마다 픽셀을 다시 계산하므로, 지도를 끌거나
    확대해도 창이 **아이콘을 따라간다**(시설물관리의 팝업과 같은 동작).
  */
  const [facilityPick, setFacilityPick] = useState(null);
  const facilityPickRef = useRef(null);
  facilityPickRef.current = facilityPick;

  /*
    정보 창을 **끌어 옮긴 거리**(2026-12-01 사용자 요청). 자리를 통째로 기억하지 않고
    **아이콘 자리에서 얼마나 밀렸는지**만 들고 있다 — 그래야 옮긴 뒤에도 지도를 끌면
    창이 계속 아이콘을 따라간다(자리를 고정하면 지도만 움직여 엉뚱한 곳을 가리킨다).
    다른 시설을 누르면 0 으로 되돌린다.
  */
  const [cardShift, setCardShift] = useState({ x: 0, y: 0, pinned: false });

  /*
    CCTV 창의 너비(2026-12-01). **직전에 맞춰 둔 크기를 기억한다** — 영상을 크게 보는 사람은
    누를 때마다 다시 키워야 하면 그게 더 번거롭다. 새로 고치면 기본값으로 돌아간다.
  */
  const [streamWidth, setStreamWidth] = useState(lastStreamWidth);

  /*
    끌기·크기 조절은 **창 밖으로 커서가 나가도 이어져야** 하므로 창(window)에서 듣는다.
    카드 위에서만 들으면 빨리 끌 때 커서가 카드를 앞질러 **중간에 끊긴다**.
  */
  const cardDragRef = useRef(null);
  useEffect(() => {
    const onMove = (event) => {
      const drag = cardDragRef.current;
      if (!drag) return;
      if (drag.mode === "move") {
        setCardShift({
          x: drag.baseX + (event.clientX - drag.startX),
          y: drag.baseY + (event.clientY - drag.startY),
          pinned: true,
        });
      } else {
        const vw = typeof window === "undefined" ? 1200 : window.innerWidth;
        const next = Math.round(
          Math.min(
            Math.max(drag.baseW + (event.clientX - drag.startX), FACILITY_CARD_MIN_W),
            Math.min(FACILITY_CARD_MAX_W, vw - 48)
          )
        );
        lastStreamWidth = next;
        setStreamWidth(next);
      }
    };
    const onUp = () => {
      if (!cardDragRef.current) return;
      cardDragRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  const startCardDrag = (mode) => (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    /*
      처음 끌기 시작할 때 **지금 보이는 자리를 그대로 이어받는다.** 끄는 순간부터는 넘기기
      없는 기준으로 자리를 재므로, 그 차이를 미리 더해 두지 않으면 창이 한 번 **덜컥**
      움직인다(넘겨져 있던 창이면 카드 너비만큼).
    */
    let baseX = cardShift.x;
    let baseY = cardShift.y;
    if (mode === "move" && !cardShift.pinned && facilityPick) {
      const box = containerRef.current
        ? { w: containerRef.current.clientWidth, h: containerRef.current.clientHeight }
        : null;
      const shown = facilityAnchor(facilityPick, box, false);
      const plain = facilityAnchor(facilityPick, box, true);
      baseX += shown.left - plain.left;
      baseY += shown.top - plain.top;
    }
    cardDragRef.current = {
      mode,
      startX: event.clientX,
      startY: event.clientY,
      baseX,
      baseY,
      baseW: streamWidth,
    };
    // 끄는 동안 글자가 선택되면 파랗게 번진다
    document.body.style.cursor = mode === "move" ? "grabbing" : "nwse-resize";
    document.body.style.userSelect = "none";
  };

  /*
    배경지도 고르기(2026-11-25 사용자 요청). 지도를 다시 만들지 않고 **레이어 보이기만** 바꾸므로
    고르는 순간 바로 바뀐다. 기본은 일반 지도다 — 위성은 글자가 묻히고 지형은 국외 서버라 느리다.
    `ref` 를 함께 두는 것은 지도를 만드는 효과(한 번만 도는)가 **그때의 선택**을 읽어야 하기 때문이다.
  */
  const [baseMap, setBaseMap] = useState("common");
  const baseMapRef = useRef(baseMap);
  baseMapRef.current = baseMap;
  const baseLayersRef = useRef(null);

  /*
    단계 알림(2026-11-25). **바뀐 순간에만** 띄우고 스스로 사라진다.
    `levelShownRef` 가 직전에 띄운 문구를 들고 있어, 지도를 조금씩 움직여 같은 단계가 다시
    계산돼도 다시 뜨지 않는다 — 지도를 끌 때마다 깜빡이면 그게 더 거슬린다.
  */
  const [levelToast, setLevelToast] = useState(null);
  const [levelToastIn, setLevelToastIn] = useState(false);
  const levelShownRef = useRef("");
  const [pinInfo, setPinInfo] = useState(null);
  // "핀 준비 안 됨" 응답을 받았을 때 **스스로 다시 물어보기 위한** 횟수 세기.
  // 서버가 잠깐 끊겼다 돌아오는 동안(재기동·DB 연결 끊김) 한 번 받은 "준비 중"을 계속 들고 있으면
  // 화면에는 끝까지 핀이 없다 — 사용자가 새로 고쳐야 했다(2026-10-22 두 번 발생).
  const [pinRetry, setPinRetry] = useState(0);
  const [range, setRange] = useState({ min: 0, max: 0 });
  // 지역 색칠(경계)을 보일지. 핀이 뜨는 줌에서는 경계선·지역 라벨이 핀과 겹쳐 어지럽다.

  // 스타일 함수는 지도 생성 시 한 번 묶이므로, 그 안에서 읽는 값은 ref 로 둔다
  const rangeRef = useRef(range);
  rangeRef.current = range;
  const selectedRef = useRef(selectedAptSeq);
  selectedRef.current = selectedAptSeq;
  const propertyTypeRef = useRef(propertyType);
  propertyTypeRef.current = propertyType;
  // 거르개는 스타일 함수 안에서 읽는다(스타일 함수는 지도를 만들 때 한 번만 묶인다).
  // 올해는 연식 계산 기준이라 한 번만 구해 둔다.
  const filterRef = useRef(pinFilter);
  filterRef.current = pinFilter;
  const thisYearRef = useRef(new Date().getFullYear());
  // 내가 담은 단지·메모(2026-11-25). 핀 모양을 정할 때만 읽으므로 ref 로 둔다 — state 로 두면
  // 바뀔 때마다 지도 전체가 다시 만들어진다. 값이 바뀌면 아래 효과가 핀만 다시 그리게 한다.
  const marksRef = useRef(memberMarks);
  marksRef.current = memberMarks;
  // 핀이 새로 도착한 시각. 거르개 개수를 다시 세는 신호로만 쓴다.
  const [pinLoadedAt, setPinLoadedAt] = useState(0);
  /*
    **핀을 받는 중인지**(2026-12-18 사용자 지적: "처음 들어가면 핀이 뜨는 데 3~4초가 걸려
    아무것도 안 나오는 것처럼 보인다"). 지도는 먼저 그려지는데 핀만 비어 있으면 "이 동네에는
    단지가 없나" 로 읽힌다. 받는 동안 지도 아래 가운데에 "단지 불러오는 중" 을 띄운다.
    빠르게 끝나는 조회에서 깜빡이지 않도록 **0.25초가 지나야** 보인다(`pinLoadingShown`).
  */
  const [pinLoading, setPinLoading] = useState(false);
  const [pinLoadingShown, setPinLoadingShown] = useState(false);
  const onSelectComplexRef = useRef(onSelectComplex);
  onSelectComplexRef.current = onSelectComplex;
  const onMapPickRef = useRef(onMapPick);
  onMapPickRef.current = onMapPick;
  const mapPickReadyRef = useRef(mapPickReady);
  mapPickReadyRef.current = mapPickReady;
  // 오른쪽 클릭 메뉴 — { x, y, lon, lat, name, address, apt_seq, loading }
  const [pickMenu, setPickMenu] = useState(null);
  // 길게 눌러 메뉴를 연 손가락을 뗄 때 지도는 그것을 "누름" 으로 읽는다 — 그 누름은 버린다
  const suppressClickUntilRef = useRef(0);
  // 테두리 넓이를 바깥(상세 패널)에 알리는 통로. 효과의 의존성이 흔들리지 않게 ref 로 둔다.
  const onBoundaryAreaRef = useRef(onBoundaryArea);
  onBoundaryAreaRef.current = onBoundaryArea;
  // 지도가 아직 안 뜬 상태에서 들어온 "이 지역으로 가자" 요청을 기억해 둔다
  const pendingFocusRef = useRef(null);

  /** 지도 중심이 들어 있는 지역 코드를 찾는다(경계를 들고 있으므로 서버에 묻지 않는다). */
  const codeAtCenter = useCallback((source, center) => {
    let found = null;
    source.forEachFeature((feature) => {
      if (found) return;
      const geometry = feature.getGeometry();
      if (geometry && geometry.intersectsCoordinate(center)) {
        found = feature.get("code");
      }
    });
    return found;
  }, []);

  // ── 지도 만들기(한 번만) ────────────────────────────────────────────────
  useEffect(() => {
    if (mapRef.current) return;
    ensureOlCss();

    const regionStyleFn = (feature) => regionStyle(feature, rangeRef.current);
    const sidoLayer = new VectorLayer({
      source: sidoSourceRef.current,
      style: regionStyleFn,
      declutter: true,
      visible: false,
    });
    const sggLayer = new VectorLayer({
      source: sggSourceRef.current,
      style: regionStyleFn,
      declutter: true,
      visible: false,
    });
    const emdLayer = new VectorLayer({
      source: emdSourceRef.current,
      style: regionStyleFn,
      declutter: true,
      visible: true,
    });
    // 테두리는 핀 **아래**에 둔다 — 위에 두면 반투명 면이 가격 라벨을 덮는다
    const boundaryLayer = new VectorLayer({
      source: boundarySourceRef.current,
      style: boundaryStyle,
      zIndex: 5,
    });
    const pinLayer = new VectorLayer({
      source: pinSourceRef.current,
      style: (feature) =>
        pinStyle(
          feature,
          selectedRef.current,
          filterRef.current,
          thisYearRef.current,
          marksRef.current,
          propertyTypeRef.current
        ),
      declutter: true,
      zIndex: 10,
    });
    /*
      주변시설(2026-11-27) — **단지 핀보다 아래**에 둔다. 위에 두면 작은 점들이 가격 말풍선을
      가린다. 아파트를 보러 온 화면이라 단지가 먼저다.

      `declutter` 는 **글자에만** 건다(2026-11-27). 아이콘 아래 이름을 적게 되면서 글자가 서로
      겹쳐 읽히지 않는데, 레이어 전체에 걸면 **겹친 아이콘이 통째로 사라져** "몇 개 있는지" 가
      보이지 않는다. 그래서 아이콘은 `declutterMode: "none"`(늘 그린다), 글자만 정리한다.
    */
    const facilityLayer = new VectorLayer({
      source: facilitySourceRef.current,
      style: facilityStyle,
      declutter: true,
      zIndex: 8,
    });
    /*
      임장 동선(2026-12-16) — **단지 핀보다 위**에 둔다. 동선을 켰다는 것은 지금 그 순서를
      보겠다는 뜻이라 번호가 가격 말풍선에 가리면 안 된다. 몇 곳뿐이라 정리(declutter)도 걸지 않는다.
    */
    const routeLayer = new VectorLayer({
      source: routeSourceRef.current,
      style: routeStyle,
      zIndex: 12,
    });
    layersRef.current = {
      sido: sidoLayer, sgg: sggLayer, emd: emdLayer, pin: pinLayer,
      boundary: boundaryLayer, facility: facilityLayer, route: routeLayer,
    };

    // 배경지도 세 가지(2026-11-25 사용자 요청). 한 번 만들어 두고 **보이기만 바꾼다** —
    // 고를 때마다 레이어를 지웠다 만들면 타일을 처음부터 다시 받아 깜빡인다.
    const baseTileLayers = buildBaseLayers();
    baseLayersRef.current = baseTileLayers;
    applyBaseMap(baseTileLayers, baseMapRef.current);

    const map = new Map({
      target: containerRef.current,
      layers: [
        baseTileLayers.common,
        baseTileLayers.satellite,
        baseTileLayers.terrain,
        baseTileLayers.hybrid,
        sidoLayer,
        sggLayer,
        emdLayer,
        boundaryLayer,
        facilityLayer,
        pinLayer,
        routeLayer,
      ],
      // 기본 위치는 화면 기본 지역(서울 강남구). 줌은 단지가 보이는 14에서 시작한다.
      view: new View({
        center: fromLonLat([127.047, 37.5172]),
        zoom: INITIAL_ZOOM,
        minZoom: 6,
        maxZoom: 18,
      }),
      /*
        기본 단추 중 **회전 되돌리기(ol-rotate)는 뺀다**(2026-11-25 사용자 지적).
        이 지도는 회전시킬 수단이 없어 그 단추는 언제나 아무 일도 하지 않는데, 왼쪽 패널을
        접으면 왼쪽 위에 혼자 덩그러니 보였다. OpenLayers 는 회전이 0 일 때 이 단추를
        `ol-hidden` 으로 숨기지만, 이 저장소는 `ol.css` 를 들이지 않고 필요한 규칙만 옮겨
        적으므로(아래 OL_BASE_CSS) 그 숨김 규칙이 없다. 숨기는 규칙을 더하는 대신 단추 자체를
        만들지 않는다 — 쓰지 않는 것을 그려 두고 가릴 이유가 없다.
      */
      controls: defaultControls({ rotate: false }),
    });

    const syncView = () => {
      const view = map.getView();
      /*
        **크기를 모를 때는 읽지 않는다**(2026-12-15). 지도를 만든 직후에는 `getSize()` 가
        아직 없을 수 있는데, 그대로 넓이를 재면 엉뚱한 상자가 나오고 **그 상자로 핀을 한 번
        받아 버린다.** 같은 질의는 다시 받지 않으므로 첫 화면만 핀이 비고, 지도를 조금
        움직여야(=제대로 된 상자로 다시 물어야) 그제서야 핀이 뜬다.
      */
      const size = map.getSize();
      if (!size || !size[0] || !size[1]) return;
      const nextZoom = view.getZoom();
      const center = view.getCenter();
      const extent = view.calculateExtent(size);
      setZoom(nextZoom);
      setBbox(extent);

      const wantLevel = levelForZoom(nextZoom);
      setLevel(wantLevel);

      // 중심이 어느 시도·시군구 안인지 — 밀고 간 곳이 바뀌면 그 지역을 따라간다
      const sidoAtCenter = codeAtCenter(sidoSourceRef.current, center);
      if (sidoAtCenter) {
        setActiveSido((prev) => (prev === sidoAtCenter ? prev : sidoAtCenter));
      }
      if (wantLevel !== "sido") {
        const sggAtCenter = codeAtCenter(sggSourceRef.current, center);
        if (sggAtCenter) {
          setActiveSgg((prev) => (prev === sggAtCenter ? prev : sggAtCenter));
        }
      }
    };

    map.on("moveend", syncView);

    // 지도를 움직이면 쪽지를 치운다 — 마우스가 그대로면 `pointermove` 가 오지 않아
    // 쪽지가 **옛 자리에 그대로 남는다**(핀은 떠나고 쪽지만 남아 엉뚱한 단지를 가리킨다)
    map.on("movestart", () => setNotePeek(null));

    /*
      시설 정보 창을 **아이콘에 붙여 둔다** — 지도가 다시 그려질 때마다 그 시설의 좌표를
      화면 위치로 바꿔 창을 옮긴다. 여기서 닫지 않는다(2026-12-01): 종전에는 `pointermove`
      에서 창을 닫았는데 마우스를 조금만 움직여도 사라져 사실상 열리지 않았다.
    */
    map.on("postrender", () => {
      const pick = facilityPickRef.current;
      if (!pick || !pick.coord) return;
      const pixel = map.getPixelFromCoordinate(pick.coord);
      if (!pixel) return;
      const left = Math.round(pixel[0]);
      const top = Math.round(pixel[1]);
      if (left === pick.left && top === pick.top) return;
      setFacilityPick((prev) => (prev && prev.coord === pick.coord ? { ...prev, left, top } : prev));
    });

    map.on("pointermove", (event) => {
      if (event.dragging) return;
      const feature = map.forEachFeatureAtPixel(event.pixel, (f) => f, { hitTolerance: 3 });
      setHovered(feature ? feature.getProperties() : null);
      map.getTargetElement().style.cursor = feature ? "pointer" : "";
      setNotePeek(peekFor(map, feature, marksRef.current));
    });

    // 지도 밖으로 나가면 떠 있던 설명·메모를 치운다 — `pointermove` 는 밖에서는 오지 않아
    // 마지막 핀의 메모가 그대로 붙어 있었다
    map.getViewport().addEventListener("pointerleave", () => {
      setHovered(null);
      setNotePeek(null);
    });

    map.on("singleclick", (event) => {
      // 핀을 먼저 본다 — 핀은 경계 위에 떠 있으므로 둘이 겹치면 핀이 우선이다
      // 길게 눌러 메뉴를 연 직후의 누름은 무시한다(메뉴가 열리자마자 닫히고 핀이 열렸다)
      if (Date.now() < suppressClickUntilRef.current) return;
      // 지도를 누르면 오른쪽 클릭 메뉴는 닫는다(메뉴 바깥을 누른 것이다)
      setPickMenu(null);
      const pin = map.forEachFeatureAtPixel(event.pixel, (f) => (f.get("apt_seq") ? f : null), {
        hitTolerance: 5,
      });
      if (pin) {
        setFacilityPick(null);
        if (onSelectComplexRef.current) {
          // 핀 좌표를 함께 넘긴다 — 상세를 받기 전부터 길찾기 버튼을 그릴 수 있다(2026-12-17)
          const props = pin.getProperties();
          const geometry = pin.getGeometry();
          const [lon, lat] = geometry ? toLonLat(geometry.getCoordinates()) : [null, null];
          onSelectComplexRef.current({ ...props, lon, lat });
        }
        return;
      }
      /*
        주변시설을 누르면 **그 자리에 작은 정보 창**을 띄운다(2026-11-27 사용자 요청) —
        지도 서비스에서 시설을 누르는 것과 같은 동작이다. 단지 핀보다 **뒤에** 본다:
        둘이 겹치면 아파트가 먼저다(이 화면의 주인공이다).
      */
      const facility = map.forEachFeatureAtPixel(event.pixel, (f) => (f.get("kind") ? f : null), {
        hitTolerance: 4,
      });
      if (facility) {
        const point = facility.getGeometry();
        const coord = point ? point.getCoordinates() : null;
        const pixel = coord ? map.getPixelFromCoordinate(coord) : null;
        // 다른 시설을 누르면 **끌어 둔 자리를 버린다** — 새 아이콘 옆에서 다시 시작한다
        setCardShift({ x: 0, y: 0, pinned: false });
        setFacilityPick(
          pixel
            ? {
                kind: facility.get("kind"),
                name: facility.get("name"),
                info: facility.get("info"),
                stream: facility.get("stream"),
                coord,
                left: Math.round(pixel[0]),
                top: Math.round(pixel[1]),
              }
            : null
        );
        return;
      }
      setFacilityPick(null);
      const region = map.forEachFeatureAtPixel(event.pixel, (f) => (f.get("code") ? f : null));
      if (!region) return;
      // 지역을 누르면 그 지역으로 당긴다 — 당기면 단계가 저절로 한 칸 내려간다
      const geometry = region.getGeometry();
      if (geometry) {
        map.getView().fit(geometry.getExtent(), {
          padding: [60, 60, 60, 60],
          duration: 420,
          maxZoom: 15,
        });
      }
    });

    mapRef.current = map;
    // 처음 한 번은 현재 뷰 상태를 그대로 읽어 조회를 시작한다(moveend 를 기다리지 않도록)
    syncView();
    /*
      **크기가 잡히면 한 번 더 읽는다.** 위의 첫 호출은 크기를 모르면 아무 일도 하지 않고
      지나가므로, 그때 핀을 받을 기회가 사라진다. 패널을 접고 펴 지도 칸이 바뀔 때도 같다
      (`change:size`). 같은 상자면 질의 키가 같아 다시 받지 않으므로 호출이 늘지 않는다.
    */
    map.once("rendercomplete", syncView);
    map.on("change:size", syncView);

    /*
      진입 직후에는 단지가 보이는 줌을 유지한다.

      지도를 만드는 순간 휠 이벤트가 한 번 들어오거나, 크기가 0이었다가 잡히면서
      뷰가 멀어지면 첫 화면만 단지가 없다. 그 짧은 동안은 휠을 삼키고, 줌이
      핀 선 아래로 내려가면 처음 줌으로 되돌린다. 이후에는 사용자가 멀게 본 것을 존중한다.
    */
    const bornAt = Date.now();
    const viewport = map.getViewport();
    const swallowEarlyWheel = (event) => {
      if (Date.now() - bornAt > ENTRY_ZOOM_GUARD_MS) {
        viewport.removeEventListener("wheel", swallowEarlyWheel, true);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    viewport.addEventListener("wheel", swallowEarlyWheel, { capture: true, passive: false });

    let correctingZoom = false;
    const keepEntryZoom = () => {
      if (Date.now() - bornAt > ENTRY_ZOOM_GUARD_MS) {
        map.un("moveend", keepEntryZoom);
        return;
      }
      if (correctingZoom || routeFitRef.current) return;
      const current = map.getView().getZoom();
      if (showsApartmentZoom(current)) return;
      correctingZoom = true;
      map.getView().setZoom(INITIAL_ZOOM);
      correctingZoom = false;
    };
    map.on("moveend", keepEntryZoom);

    return () => {
      viewport.removeEventListener("wheel", swallowEarlyWheel, true);
      map.un("moveend", keepEntryZoom);
      map.un("change:size", syncView);
      map.setTarget(undefined);
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 보이는 레이어를 단계에 맞춘다.
   *
   * **핀이 뜨는 줌(PIN_ZOOM 이상)에서는 지역 경계를 감춘다** — 읍면동 경계선과 지역 평균가
   * 라벨이 아파트 핀·가격 라벨과 겹쳐 글자가 서로 밟힌다. 그 줌에서는 이미 단지가 주인공이고,
   * 지역별 시세는 왼쪽 패널(목록·추세·순위)에서 본다.
   */
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers.sido) return;
    // **지역 경계는 그리지 않는다**(2026-10-28 읍면동 · 2026-10-29 시군구·시도, 사용자 요청).
    // 경계선과 지역 평균가 라벨이 단지 영역·핀과 겹쳐 지도가 읽히지 않았다. 지도는 아파트만
    // 보여 주고, 지역별 시세는 왼쪽 패널(목록·추세·순위)에서 본다.
    //
    // **경계 자체는 계속 받아 둔다 — 받는 것까지 멈추지 말 것.**
    // ① 지도 중심이 어느 지역 안인지 판단한다(서버에 역지오코딩을 묻지 않는 구조다)
    // ② 패널에서 지역을 고르면 그 자리로 지도를 옮긴다(focusRequest)
    // 모든 매물 종류에서 행정구역 경계 폴리곤은 숨기고 핀 중심으로 보여 준다
    // (논현동·삼성동 같은 법정동 바운더리가 지도를 덮지 않도록 항상 비표시).
    layers.sido.setVisible(false);
    layers.sgg.setVisible(false);
    layers.emd.setVisible(false);
  }, [level, zoom, propertyType]);

  // 지금 보고 있는 지역을 바깥(패널)에 알린다
  useEffect(() => {
    if (!onRegionChange) return;
    onRegionChange({
      level,
      sidoCd: activeSido,
      sggCd: level === "sido" ? "" : activeSgg,
      zoom,
    });
    // onRegionChange 가 매 렌더 새로 만들어질 수 있어 값만 의존성에 둔다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level, activeSido, activeSgg, zoom]);

  /**
   * 한 단계의 경계+집계를 받아 그 레이어에 채운다.
   *
   * <p>전국 시도 집계는 서버가 계산하는 데 수십 초가 걸려 <b>경계를 먼저 주고 집계는 뒤에서</b>
   * 만든다(`stats_pending`). 그 경우 잠시 뒤 한 번 더 물어 색을 채운다 — 기다리는 동안에도
   * 지도는 움직인다.
   */
  const loadRegions = useCallback(
    (targetLevel, params, source) => {
      if (!fromYm || !toYm) return Promise.resolve();
      setLoading(true);
      setError("");
      return fetchMapRegions(propertyType, { level: targetLevel, fromYm, toYm, ...params })
        .then((geojson) => {
          const features = geoJsonFormat.readFeatures(geojson);
          source.clear();
          source.addFeatures(features);
          applyColorRange(features, setRange);
          source.changed();
          // 기다리던 "이 지역으로" 요청이 있으면 지금 맞춰 준다
          applyPendingFocus(pendingFocusRef, mapRef.current, source);
          return Boolean(geojson.stats_pending);
        })
        .catch((e) => {
          setError(e.message);
          return false;
        })
        .finally(() => setLoading(false));
    },
    [propertyType, fromYm, toYm]
  );

  // 시도 경계는 항상 들고 있는다 — 보이지 않을 때도 "지금 어느 시도인가"를 이것으로 판단한다.
  // 평소에는 **경계만**(stats=0) 받는다. 전국 평균은 990만 건을 읽어야 나오므로, 보지도 않는
  // 동안 그걸 깨우면 첫 화면이 수십 초 느려진다(2026-10-15 실측 28초).
  useEffect(() => {
    const wantStats = level === "sido";
    let timer = null;
    loadRegions(
      "sido",
      wantStats ? {} : { stats: 0 },
      sidoSourceRef.current
    ).then((pending) => {
      if (!pending) return;
      // 서버가 뒤에서 계산 중이다 — 한 번 더 물어 색을 채운다
      timer = setTimeout(() => {
        loadRegions("sido", {}, sidoSourceRef.current);
      }, 6000);
    });
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [loadRegions, level]);

  // 보고 있는 시도의 시군구 경계
  useEffect(() => {
    if (!activeSido) return;
    loadRegions("sgg", { sidoCd: activeSido }, sggSourceRef.current);
  }, [loadRegions, activeSido]);

  // 보고 있는 시군구의 읍면동 경계
  useEffect(() => {
    if (!activeSgg) return;
    loadRegions("emd", { sggCd: activeSgg }, emdSourceRef.current);
  }, [loadRegions, activeSgg]);

  // ── 주변시설 레이어 ─────────────────────────────────────────────────────
  /*
    켠 종류만 받아 점으로 찍는다(2026-11-27 사용자 요청).

    **켠 것이 없으면 아예 부르지 않는다** — 평소에는 지도를 움직여도 비용이 0 이다.
    배율이 낮으면 받아도 수천 개가 겹쳐 읽히지 않으므로 그때도 부르지 않고 비운다.
    화면 영역 키는 단지 핀과 같은 방식으로 1km 단위로 끊어, 조금 움직였을 때 다시 받지 않는다.
  */
  const facilityKey = (facilityKinds || []).join(",");
  const facilityBboxKey = useMemo(() => {
    if (!bbox || !showsApartmentZoom(zoom)) return "";
    /*
      **바깥쪽으로 끊는다**(아래는 내림, 위는 올림). 양쪽 다 반올림하면 **크게 확대했을 때
      두 끝이 같은 값이 돼 상자가 납작해지고 아무것도 안 나온다** — 최대 배율에서 레이어가
      사라지던 원인이다(2026-11-27 사용자 지적). 바깥으로 끊으면 상자는 늘 1km 이상이다.
    */
    const down = (v) => Math.floor(v / 1000) * 1000;
    const up = (v) => Math.ceil(v / 1000) * 1000;
    return [down(bbox[0]), down(bbox[1]), up(bbox[2]), up(bbox[3])].join(",");
  }, [bbox, zoom]);

  useEffect(() => {
    if (!facilityKey || !facilityBboxKey) {
      facilitySourceRef.current.clear();
      /*
        **배율이 모자란 것과 켠 것이 없는 것을 구분해 알린다** — 화면이 "더 확대하세요" 를
        띄울지 말지 정해야 한다. null = 너무 멀어서 안 그림, {} = 켠 종류가 없음.
      */
      if (onFacilityCounts) onFacilityCounts(facilityKey && !facilityBboxKey ? null : {});
      return undefined;
    }
    let alive = true;
    fetchMapFacilities(propertyType, facilityBboxKey, facilityKey.split(","))
      .then((data) => {
        if (!alive) return;
        facilitySourceRef.current.clear();
        const counts = {};
        const features = [];
        ((data && data.items) || []).forEach((row) => {
          if (row.lon == null || row.lat == null) return;
          counts[row.kind] = (counts[row.kind] || 0) + 1;
          const feature = new Feature(new Point(fromLonLat([Number(row.lon), Number(row.lat)])));
          feature.set("kind", row.kind);
          feature.set("name", row.name || "");
          // 눌렀을 때 보여 줄 세부 항목(주소·전화번호 등) — 서버가 사람이 읽을 이름으로 붙여 보낸다
          feature.set("info", row.info || null);
          // CCTV 만 영상 주소가 온다(나머지는 null) — 눌렀을 때 그 자리에서 틀어 준다
          feature.set("stream", row.stream || null);
          features.push(feature);
        });
        if (features.length > 0) facilitySourceRef.current.addFeatures(features);
        if (onFacilityCounts) onFacilityCounts(counts);
      })
      .catch(() => {
        if (!alive) return;
        // 시설이 안 뜰 뿐이다 — 지도와 단지 핀은 그대로 돌아야 한다
        facilitySourceRef.current.clear();
        if (onFacilityCounts) onFacilityCounts({});
      });
    return () => {
      alive = false;
    };
  }, [propertyType, facilityKey, facilityBboxKey, onFacilityCounts]);

  /*
    켜 둔 종류에서 빠지거나 배율이 모자라 레이어를 그리지 않게 되면 **그 정보 창도 닫는다**
    — 아이콘은 사라졌는데 설명만 떠 있으면 무엇을 가리키는지 알 수 없다(2026-12-01).
  */
  useEffect(() => {
    if (!facilityPick) return;
    const on = facilityKey ? facilityKey.split(",") : [];
    if (!facilityBboxKey || on.indexOf(facilityPick.kind) === -1) setFacilityPick(null);
  }, [facilityKey, facilityBboxKey, facilityPick]);

  /*
    관심·목표가·메모·임장을 남긴 단지 키를 **한 줄로** 모은다. 서버에 보내 "먼저 고르게" 하는
    값이라, 내용이 같으면 문자열도 같아야 한다(바뀔 때만 다시 불러야 하므로 정렬해 둔다).
  */
  const markedKeys = useMemo(() => {
    if (!memberMarks) return "";
    const set = {};
    Object.keys(memberMarks.favorites || {}).forEach((key) => {
      set[key] = true;
    });
    Object.keys(memberMarks.notes || {}).forEach((key) => {
      set[key] = true;
    });
    Object.keys(memberMarks.targets || {}).forEach((key) => {
      set[key] = true;
    });
    Object.keys(memberMarks.reviews || {}).forEach((key) => {
      set[key] = true;
    });
    return Object.keys(set).sort().join(",");
  }, [memberMarks]);

  // ── 단지 핀 ─────────────────────────────────────────────────────────────
  // 화면 영역이 바뀌면 그 안의 단지를 받는다. 가로·세로로 조금 넓게 받아 두어 살짝 움직일 때는
  // 다시 부르지 않는다(지도 서비스의 map-wfs.js 와 같은 방식).
  /*
    **배율이 낮으면 핀을 아예 받지 않는다.** 시·도가 보이는 화면에 단지를 뿌리면 지도가
    읽히지 않는다 — 그 구간은 지역 색칠이 주인공이다.

    2026-12-02 에 "내 단지만이라도 띄우자" 로 바꿨다가 **되돌렸다**(사용자 지적: "아파트가
    보이지 않아야 하는 뷰에서도 즐겨찾기한 단지가 보인다"). 배율이 단계를 정한다는 규칙에
    예외를 두면 그 화면이 무엇을 보여 주는 곳인지가 흐려진다.
  */
  // 지도가 화면 크기를 한 번이라도 쟀는지 — 재기 전에는 핀을 묻지 않는다(아래 핀 effect)
  const mapMeasured = Boolean(bbox);
  const pinBboxKey = useMemo(() => {
    if (!bbox || !showsApartmentZoom(zoom)) return "";
    const pad = (bbox[2] - bbox[0]) * 0.25;
    const padY = (bbox[3] - bbox[1]) * 0.25;
    // 1km 단위로 **바깥쪽으로** 끊어 키를 만든다 — 조금 움직였을 때 같은 키가 되게 하되,
    // 크게 확대했을 때 양끝이 같은 값이 돼 상자가 납작해지지 않게 한다(주변시설과 같은 이유).
    const down = (v) => Math.floor(v / 1000) * 1000;
    const up = (v) => Math.ceil(v / 1000) * 1000;
    return [
      down(bbox[0] - pad),
      down(bbox[1] - padY),
      up(bbox[2] + pad),
      up(bbox[3] + padY),
    ].join(",");
  }, [bbox, zoom]);

  /**
   * 상한에 잘려 빠진 **내 단지만** 따로 받아 지도에 더한다(2026-12-09).
   *
   * <p>화면 영역 조회(무겁다)에 내 단지 목록을 섞으면 사람마다 응답이 달라져 **캐시를 서로
   * 나눠 쓰지 못한다.** 그래서 무거운 쪽은 모두가 같은 것을 받고, 사람마다 다른 부분만
   * 이 가벼운 조회(기본키로 몇 개)로 받아 더한다. 이미 올라와 있는 단지는 건너뛴다.
   */
  const topUpMarkedPins = useCallback(
    (keys) => {
      if (!keys) return;
      /*
        **이미 올라와 있는 단지는 빼고 묻는다.** 핀에는 따로 번호(feature id)를 붙이지 않으므로
        속성(`apt_seq`)으로 모은다 — 300개짜리를 한 번 훑는 일이라 비용이 없다.
      */
      const onMap = new Set();
      pinSourceRef.current.getFeatures().forEach((feature) => {
        const key = feature.get("apt_seq");
        if (key) onMap.add(key);
      });
      const want = keys.split(",").filter((key) => key && !onMap.has(key));
      if (want.length === 0) return;
      fetchMapComplexes(propertyType, {
        // 보충 조회는 bbox 를 보지 않지만 **형식 검사는 지나야** 한다(최소 < 최대)
        bbox: "0,0,1,1",
        fromYm,
        toYm,
        keys: want.join(","),
        onlyKeys: 1,
      })
        .then((geojson) => {
          const features = (geojson.features || []).filter((item) => {
            const key = item.properties && item.properties.apt_seq;
            return key && !onMap.has(key);
          });
          if (features.length === 0) return;
          pinSourceRef.current.addFeatures(
            geoJsonFormat.readFeatures({ type: "FeatureCollection", features })
          );
          setPinLoadedAt(Date.now());
        })
        .catch(() => {
          // 보충이 실패해도 지도는 그대로다 — 내 단지 표시만 빠진다
        });
    },
    [propertyType, fromYm, toYm]
  );

  useEffect(() => {
    if (!fromYm || !toYm) return;
    /*
      **지도 크기를 재기 전에는 묻지 않는다**(2026-12-18). 기간을 미리 정하게 되면서 이 effect 가
      지도 크기보다 먼저 돌아, 줌을 멀리 뺐을 때 쓰는 "준비 상태만 묻기" 가 첫 화면마다 한 번
      헛되이 나갔다. 크기를 재면(`mapMeasured`) 다시 돈다.
    */
    if (!mapMeasured) return;
    // 줌이 멀면 핀을 비우고, 준비 상태만 한 번 물어 본다(화면이 "왜 핀이 없는지" 알리도록)
    const probeOnly = !pinBboxKey;
    const queryBbox = probeOnly ? "13900000,4400000,14600000,4700000" : pinBboxKey;

    /*
      **내 단지 목록만 늦게 왔다고 같은 화면을 또 받지 않는다**(2026-12-09).

      첫 화면에서는 지도가 **내 단지 목록보다 먼저** 뜬다. 종전에는 그 목록을 화면 영역
      조회에 섞어 보내서, 목록이 도착하는 순간 **같은 화면을 통째로 한 번 더** 받았다
      (실측: 똑같은 핀 요청 2번 · 둘 다 1.1초, 끝나는 시각도 같다 — 서로 밀어 주고 있었다).

      지금은 화면 영역 조회에 목록을 싣지 않는다. 상한에 잘려 내 단지가 빠졌을 때만
      `topUpMarkedPins` 가 **그 단지들만** 따로 받아 더한다.

      **"내 단지가 응답에 없으면 다시 받는다"로 판정하지 말 것** — 화면 밖에 있는 내 단지는
      무엇을 해도 응답에 없으므로 끝없이 다시 받는다. 잘렸는지는 **서버가 알려 준다**.
    */
    latestMarkedKeysRef.current = markedKeys || "";
    const queryKey = [propertyType, queryBbox, fromYm, toYm, probeOnly].join("|");
    if (pinQueryRef.current === queryKey && pinRetry === pinQueryRetryRef.current) {
      // 지금 받고 있는 중이면 기다린다 — 끝난 뒤에 다시 받을지 따진다
      if (pinInFlightRef.current === queryKey) return undefined;
      /*
        화면 영역 조회는 누구에게나 같으므로 **같은 질의면 다시 받을 일이 없다.** 내 단지
        목록이 늦게 와도 여기서는 아무 일도 하지 않고, 잘렸을 때만 아래 보충 조회가 돈다.
      */
      if (!pinTruncatedRef.current || !markedKeys) return undefined;
      topUpMarkedPins(markedKeys);
      return undefined;
    }
    pinQueryRef.current = queryKey;
    pinQueryRetryRef.current = pinRetry;
    pinInFlightRef.current = queryKey;
    // 새 질의를 보내면 앞 질의가 걸어 둔 재시도는 필요 없다
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    /*
      **응답을 버릴지는 "더 새 질의가 나갔는가" 로만 정한다**(2026-12-16 사용자 지적:
      "처음 접속했을 때 · 캐시를 지웠을 때 핀이 안 나오고, 지도를 조금 움직여야 나온다").

      종전에는 이 effect 의 정리 함수가 `alive = false` 를 걸었다. 그런데 이 effect 는
      **내 단지 목록(`markedKeys`)이 바뀌어도** 다시 돈다. 첫 화면에서는 핀 요청이 가는
      도중에 그 목록이 도착하므로 ① 정리 함수가 앞 요청을 "죽은 것" 으로 만들고 ② 다시 돈
      effect 는 같은 질의가 "받는 중" 이라 기다리기만 하고 ③ 앞 요청의 응답은 `alive` 가
      false 라 버려져 **핀이 끝내 그려지지 않았다.** `pinInFlightRef` 도 비워지지 않아 같은
      화면에서는 다시 받지도 않았다 — 지도를 움직여 상자가 바뀌어야 풀렸다.
      캐시를 지우면 응답이 느려져 목록이 먼저 도착하는 일이 잦아 더 잘 드러났다.
    */
    const stale = () =>
      pinUnmountedRef.current ||
      pinQueryRef.current !== queryKey ||
      pinQueryRetryRef.current !== pinRetry;
    // 줌이 멀어 준비 상태만 묻는 것은 "핀을 받는 중" 이 아니다(핀을 그리지 않는다)
    setPinLoading(!probeOnly);
    fetchMapComplexes(propertyType, {
      bbox: queryBbox,
      fromYm,
      toYm,
      limit: probeOnly ? 1 : PIN_LIMIT,
      /*
        **내 단지 목록은 여기에 싣지 않는다**(2026-12-09). 섞어 보내면 사람마다 응답이 달라져
        **이 무거운 조회의 캐시를 아무도 나눠 쓰지 못한다**(0.5초짜리다). 상한에 잘려 내
        단지가 빠졌을 때만 아래에서 **그것만 따로** 받아 더한다.
      */
    })
      .then((geojson) => {
        if (stale()) return;
        setPinInfo({
          ready: Boolean(geojson.coordinates_ready),
          total: geojson.complex_total,
          geocoded: geojson.complex_geocoded,
          reason: geojson.reason,
          message: geojson.message,
        });
        if (onPinStatus) onPinStatus(geojson);
        pinSourceRef.current.clear();
        pinInFlightRef.current = "";
        setPinLoading(false);
        /*
          상한에 **잘렸을 때만** 내 단지 목록이 결과를 바꿀 수 있다. 받는 사이에 목록이
          도착했고 잘리기까지 했다면 그때 한 번 더 받는다(다음 번에는 보낸 목록과 같아져 멈춘다).
        */
        /*
          **잘렸는지는 서버가 알려 준다**(`pins_truncated`). 받은 개수로 따지면 틀린다 —
          서버가 상한만큼 고른 뒤 "그 기간에 거래가 있는 단지만" 남기므로, 잘렸는데도 개수가
          상한보다 적다(실측: 고른 300 · 내려온 295). 옛 서버가 붙어 있으면 그 값이 없으므로
          개수로 대신 따진다.
        */
        pinTruncatedRef.current =
          !probeOnly &&
          (typeof geojson.pins_truncated === "boolean"
            ? geojson.pins_truncated
            : (geojson.features || []).length >= PIN_LIMIT);
        if (pinTruncatedRef.current && latestMarkedKeysRef.current) {
          topUpMarkedPins(latestMarkedKeysRef.current);
        }
        if (!probeOnly && geojson.features && geojson.features.length > 0) {
          pinSourceRef.current.addFeatures(geoJsonFormat.readFeatures(geojson));
        }
        // 핀이 새로 들어왔으니 거르개 개수도 다시 센다(지도를 옮길 때마다 바뀐다)
        setPinLoadedAt(Date.now());
        // 준비 안 됐다고 오면 **몇 번 더 물어본다** — 서버가 돌아오면 저절로 핀이 뜬다
        // (단독·다가구처럼 개별 핀을 제공하지 않는 종류 UNSUPPORTED 는 재시도하지 않는다)
        if (!geojson.coordinates_ready && geojson.reason !== "UNSUPPORTED" && pinRetry < PIN_RETRY_MAX) {
          retryTimerRef.current = setTimeout(() => setPinRetry((prev) => prev + 1), PIN_RETRY_MS);
        }
      })
      .catch(() => {
        if (stale()) return;
        pinSourceRef.current.clear();
        pinInFlightRef.current = "";
        setPinLoading(false);
        pinTruncatedRef.current = false;
        // 실패한 질의는 "받아 둔 것"으로 치지 않는다 — 다음 차례에 다시 부를 수 있게 비운다
        pinQueryRef.current = "";
        // 호출 자체가 실패해도 같은 이유로 다시 물어본다(게이트웨이 기동 중 등)
        if (pinRetry < PIN_RETRY_MAX) {
          retryTimerRef.current = setTimeout(() => setPinRetry((prev) => prev + 1), PIN_RETRY_MS);
        }
      });
    /*
      정리 함수를 두지 않는다 — 내 단지 목록만 바뀌어 다시 돈 것이면 가던 요청과 재시도를
      그대로 살려야 한다. 재시도는 새 질의를 보낼 때(위)와 지도가 내려갈 때(아래 effect)만 끈다.
    */
    return undefined;
    // 내 단지 목록이 바뀌면 다시 받을지 위에서 따진다(잘렸을 때만 다시 받는다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyType, pinBboxKey, fromYm, toYm, pinRetry, markedKeys, mapMeasured]);

  // 0.25초 넘게 걸릴 때만 "불러오는 중" 을 보인다 — 짧은 조회마다 깜빡이면 오히려 거슬린다
  useEffect(() => {
    if (!pinLoading) {
      setPinLoadingShown(false);
      return undefined;
    }
    const timer = setTimeout(() => setPinLoadingShown(true), PIN_LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [pinLoading]);

  // 지도가 내려가면 늦게 온 핀 응답을 버리고 걸어 둔 재시도를 끈다
  useEffect(() => {
    // 개발 모드(StrictMode)는 붙였다 떼었다 다시 붙이므로 붙을 때 되살린다
    pinUnmountedRef.current = false;
    return () => {
      pinUnmountedRef.current = true;
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, []);

  // 고른 단지나 매물 종류가 바뀌면 핀 모양을 다시 그린다
  useEffect(() => {
    pinSourceRef.current.changed();
  }, [selectedAptSeq, propertyType]);

  // 관심·메모가 바뀌면(담기·빼기·메모 저장) 그 단지 말풍선의 표시가 바로 따라 바뀐다
  useEffect(() => {
    pinSourceRef.current.changed();
  }, [memberMarks]);

  // 배경지도를 고르면 레이어 보이기만 바꾼다
  useEffect(() => {
    applyBaseMap(baseLayersRef.current, baseMap);
  }, [baseMap]);

  /**
   * 거르개가 바뀌면 다시 그리고 <b>몇 개 중 몇 개가 남았는지</b>를 화면에 알린다.
   *
   * <p>핀을 지우지 않고 스타일만 비우므로 `changed()` 한 번이면 된다. 개수를 함께 세는 것은
   * 조건이 셀 때 핀이 거의 사라지는데, 그때 "이 동네에 아파트가 없다"로 읽히기 때문이다.
   */
  useEffect(() => {
    pinSourceRef.current.changed();
    if (!onPinCount) return;
    const features = pinSourceRef.current.getFeatures();
    const shown = features.filter((f) =>
      pinMatchesFilter(f.getProperties(), pinFilter, thisYearRef.current, marksRef.current)
    ).length;
    onPinCount({ total: features.length, shown });
    // `memberMarks` 가 늦게 와도 숫자가 맞게 — 내 기록 조건은 그 값을 본다
  }, [pinFilter, onPinCount, pinLoadedAt, memberMarks]);

  /**
   * 고른 단지의 테두리를 받아 그린다.
   *
   * 핀만 있으면 단지가 어디까지인지 알 수 없어 호갱노노처럼 필지 경계를 겹쳐 준다.
   * **핀 응답에 같이 담지 않는다** — 폴리곤 하나가 수십 KB 라 화면의 300개를 한꺼번에 보내면
   * 지도를 움직일 때마다 수 MB 가 오간다. 그래서 고른 하나만 따로 받는다.
   * 아직 못 받은 단지는 오류가 아니라 available:false 로 오므로 조용히 비운다.
   */
  useEffect(() => {
    boundarySourceRef.current.clear();
    if (onBoundaryAreaRef.current) onBoundaryAreaRef.current(null);
    if (!selectedAptSeq) return undefined;

    let alive = true;
    fetchComplexBoundary(propertyType, selectedAptSeq)
      .then((res) => {
        if (!alive || !res || !res.available || !res.feature) return;
        boundarySourceRef.current.addFeatures(geoJsonFormat.readFeatures(res.feature));
        // 넓이는 서버가 테두리와 함께 준다(area_m2) — 상세 패널도 같은 값을 쓴다
        const props = res.feature.properties || {};
        const area = Number(props.area_m2);
        if (onBoundaryAreaRef.current) {
          onBoundaryAreaRef.current(Number.isFinite(area) && area > 0 ? area : null);
        }
      })
      .catch(() => {
        // 테두리가 없어도 핀과 상세는 그대로 동작한다 — 조용히 넘긴다
        if (alive) boundarySourceRef.current.clear();
      });
    return () => {
      alive = false;
    };
  }, [propertyType, selectedAptSeq]);

  // 패널에서 지역을 고르면 그 지역으로 지도를 옮긴다
  useEffect(() => {
    if (!focusRequest || !focusRequest.code) return;
    const map = mapRef.current;
    const source =
      focusRequest.level === "emd"
        ? emdSourceRef.current
        : focusRequest.level === "sgg"
          ? sggSourceRef.current
          : sidoSourceRef.current;
    pendingFocusRef.current = focusRequest;
    applyPendingFocus(pendingFocusRef, map, source);
  }, [focusRequest]);

  /**
   * 목록에서 고른 단지로 지도를 옮긴다(2026-10-29).
   *
   * <p><b>핀이 보이는 줌까지 당긴다</b> — 목록에서 고르는 사람은 보통 멀리 보고 있고, 그 자리에
   * 가도 줌이 낮으면 핀이 없어 "아무 일도 안 일어난" 것처럼 보인다(핀은 PIN_ZOOM 이상에서만
   * 받는다). 이미 더 당겨 보고 있으면 그 배율을 유지한다 — 억지로 끌어당기지 않는다.
   *
   * <p>핀을 눌러 고른 경우에는 이 요청이 오지 않는다(App 이 목록에서만 보낸다).
   */
  useEffect(() => {
    if (!complexFocus) return;
    const map = mapRef.current;
    if (!map) return;
    const lon = Number(complexFocus.lon);
    const lat = Number(complexFocus.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
    const view = map.getView();
    const current = view.getZoom() || 0;
    view.animate({
      center: fromLonLat([lon, lat]),
      zoom: Math.max(current, COMPLEX_FOCUS_ZOOM),
      duration: 450,
    });
  }, [complexFocus]);

  /**
   * 같은 날 임장 동선을 그린다(2026-12-16).
   *
   * <p>번호 핀은 단지를 누른 것과 같이 동작한다(`apt_seq` 를 들고 있어 위의 클릭 처리가 그대로
   * 그 단지를 연다). 그린 뒤에는 **모든 곳이 보이게** 지도를 맞춘다 — 한 곳만 보이면 동선이
   * 아니다. 한 곳뿐이면 그 자리로 옮기기만 한다.
   */
  useEffect(() => {
    const source = routeSourceRef.current;
    source.clear();
    const stops = (visitRoute && visitRoute.stops) || [];
    if (stops.length === 0) return;
    const coords = stops.map((stop) => fromLonLat([stop.point.lon, stop.point.lat]));
    const features = [];
    /*
      실제 길(2026-12-16)이 있으면 구간마다 그 길을 **실선**으로 그린다. 길을 못 찾은 구간과
      길찾기를 쓰지 않을 때는 지금처럼 두 단지를 **점선 직선**으로 잇는다 — 선 모양만 봐도
      어느 구간이 실제 길인지 알 수 있다.
    */
    const legs = (routeRoad && Array.isArray(routeRoad.legs) && routeRoad.legs) || [];
    const roadFeatures = [];
    // 길을 받는 중이고 앞서 받은 길도 없으면 선을 그리지 않는다(직선이 잠깐 비쳤다 사라지지 않게)
    const pending = Boolean(routeRoad && routeRoad.pending);
    /*
      대중교통(2026-12-17). 출발 → 첫 승차 · 하차 → 다음 승차 · 마지막 하차 → 도착은 걷는
      구간(점선), 탄 구간은 버스(초록) · 지하철(파랑) 실선이다. 탄 구간은 서버가 붙인
      모양(shape: 지하철 선로 · 버스 노선 길)을 따라 그리고, 없으면 타는 곳과 내리는 곳을 곧게 잇는다.
      타고 내리는 곳에는 동그라미와 이름을 붙인다.
    */
    const transitRides =
      routeRoad && routeRoad.transit && Array.isArray(routeRoad.transit.rides) ? routeRoad.transit.rides : null;
    if (transitRides && transitRides.length > 0 && coords.length >= 2) {
      const at = (lon, lat) => fromLonLat([Number(lon), Number(lat)]);
      let prev = coords[0];
      transitRides.forEach((ride) => {
        const board = at(ride.from_lon, ride.from_lat);
        const alight = at(ride.to_lon, ride.to_lat);
        const walk = new Feature(new LineString([prev, board]));
        walk.set("route_walk", true);
        roadFeatures.push(walk);
        // 서버가 실제 모양(지하철 선로 · 버스 노선 길)을 주면 그것을 따라 그린다(2026-12-17)
        const shape =
          Array.isArray(ride.shape) && ride.shape.length >= 2 ? ride.shape.map((p) => at(p[0], p[1])) : [board, alight];
        const line = new Feature(new LineString(shape));
        line.set("route_ride", RIDE_KINDS.has(ride.kind) ? ride.kind : "bus");
        roadFeatures.push(line);
        [
          [board, ride.from_name],
          [alight, ride.to_name],
        ].forEach(([coord, name]) => {
          const station = new Feature(new Point(coord));
          station.set("route_station", RIDE_KINDS.has(ride.kind) ? ride.kind : "bus");
          station.set("station_name", name || "");
          features.push(station);
        });
        prev = alight;
      });
      const lastWalk = new Feature(new LineString([prev, coords[coords.length - 1]]));
      lastWalk.set("route_walk", true);
      roadFeatures.push(lastWalk);
    }
    for (let i = 1; i < coords.length && !pending && !transitRides; i += 1) {
      const leg = legs.find((item) => item.to_index === i);
      const path = leg && leg.ok && Array.isArray(leg.path) ? leg.path : null;
      if (path && path.length >= 2) {
        const line = new Feature(
          new LineString([coords[i - 1], ...path.map((p) => fromLonLat(p)), coords[i]])
        );
        line.set("route_road", true);
        roadFeatures.push(line);
      } else {
        const line = new Feature(new LineString([coords[i - 1], coords[i]]));
        line.set("route_line", true);
        features.push(line);
      }
    }
    features.push(...roadFeatures);
    stops.forEach((stop, i) => {
      const feature = new Feature(new Point(coords[i]));
      feature.setProperties({
        // 길찾기의 출발 · 도착은 번호 대신 말풍선 이름표로 그린다(routeStyle)
        route_order: stop.badge || stop.order,
        route_end: stop.role || "",
        apt_seq: stop.apt_seq,
        apt_nm: stop.apt_nm,
        umd_nm: stop.umd_nm,
      });
      features.push(feature);
    });
    source.addFeatures(features);

    const map = mapRef.current;
    if (!map) return;
    const view = map.getView();
    /*
      지도를 맞추는 것은 **동선을 새로 열 때 한 번**이다. 걷기 ↔ 차를 바꿀 때마다 다시 맞추면
      사용자가 옮겨 둔 화면이 튄다. 다만 실제 길이 화면 밖으로 크게 돌아 나가면(강을 건너는
      다리 등) 그때만 한 번 더 넓힌다.
    */
    const fitKey = String(visitRoute.at);
    if (routeFitKeyRef.current === fitKey) {
      if (roadFeatures.length === 0) return;
      const roadExtent = createEmptyExtent();
      roadFeatures.forEach((f) => extendExtent(roadExtent, f.getGeometry().getExtent()));
      const size = map.getSize();
      if (!size || containsExtent(view.calculateExtent(size), roadExtent)) return;
      view.fit(source.getExtent(), {
        padding: routePadding || [80, 80, 80, 80],
        duration: 450,
        maxZoom: 16,
      });
      return;
    }
    routeFitKeyRef.current = fitKey;
    routeFitRef.current = true;
    // 길찾기에서 한쪽만 정한 때는 옮기지 않는다 — 방금 보고 있던 자리에서 골랐다
    if (coords.length === 1 && visitRoute.kind === "direct") return;
    if (coords.length === 1) {
      view.animate({
        center: coords[0],
        zoom: Math.max(view.getZoom() || 0, COMPLEX_FOCUS_ZOOM),
        duration: 450,
      });
      return;
    }
    view.fit(source.getExtent(), {
      padding: routePadding || [80, 80, 80, 80],
      duration: 450,
      maxZoom: 16,
    });
    // 같은 날을 다시 눌러도 다시 맞춘다(`at`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitRoute, routeRoad]);

  /**
   * "이 배율에서는 아파트가 보이지 않는다"는 토스트(2026-11-11 사용자 요청).
   *
   * <p><b>넘어간 순간에만 한 번 띄운다.</b> 줌이 낮은 동안 계속 붙여 두면, 지역 시세를 보려고
   * 일부러 줌아웃한 사람에게는 치우지 못하는 잔소리가 된다(종전 오른쪽 위 안내문이 그랬다).
   * 그래서 "보이던 → 안 보이는" 경계를 넘을 때만 띄우고 스스로 사라지게 한다. 다시 당겼다가
   * 또 줌아웃하면 다시 뜬다 — 그때는 사용자가 상태를 바꾼 것이므로 알려 주는 게 맞다.
   *
   * <p>좌표를 아직 못 받은 상태(`pinInfo.ready === false`)에서는 띄우지 않는다 — 그때는
   * "핀 준비 중" 안내가 따로 있고, 당겨도 핀이 없으니 "아파트 보기" 버튼이 거짓말이 된다.
   */
  const pinsHidden = !showsApartmentZoom(zoom);
  const [pinToast, setPinToast] = useState(null);
  const [toastIn, setToastIn] = useState(false);
  /**
   * 지금의 "핀이 숨은 구간"에서 이미 알렸는지.
   *
   * <p><b>"직전 줌과 비교"로 짜지 말 것.</b> 처음부터 멀리 보고 들어오면 좌표 준비 상태
   * (`pinInfo`)가 지도보다 늦게 도착하는데, 그때 이미 "직전에도 숨어 있었다"가 되어
   * **첫 화면에서는 한 번도 뜨지 않는다**(그렇게 짰다가 고쳤다). 구간 단위로 기억하면
   * 늦게 도착해도 그 구간의 첫 알림이 나간다.
   */
  const toastDoneRef = useRef(false);

  useEffect(() => {
    if (!pinsHidden) {
      // 핀이 보이면 할 말이 없다. 기억도 여기서 지운다 — 다시 줌아웃하면 그때 또 알린다.
      toastDoneRef.current = false;
      setPinToast(null);
      return;
    }
    if (toastDoneRef.current) return; // 이 구간에서는 이미 알렸다(또는 사용자가 닫았다)
    if (!pinInfo || !pinInfo.ready) return; // 좌표 준비 안내가 따로 나간다
    toastDoneRef.current = true;
    setPinToast(Date.now());
  }, [pinsHidden, pinInfo]);

  // 뜨고(한 틱 뒤에 보여야 전환이 걸린다) · 머물고 · 스스로 사라진다.
  useEffect(() => {
    if (!pinToast) {
      setToastIn(false);
      return undefined;
    }
    const raf = requestAnimationFrame(() => setToastIn(true));
    const fadeOut = setTimeout(() => setToastIn(false), PIN_TOAST_MS);
    const remove = setTimeout(() => setPinToast(null), PIN_TOAST_MS + 280);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(fadeOut);
      clearTimeout(remove);
    };
  }, [pinToast]);

  /** 토스트의 "아파트 보기" — 핀이 뜨는 배율까지 당긴다(중심은 그대로 둔다). */
  const zoomToPins = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    // 누른 즉시 치운다 — 줌 값은 이동이 끝난 뒤에 갱신되므로 기다리면 0.45초 동안 남아 있다.
    setPinToast(null);
    map.getView().animate({ zoom: PIN_ZOOM + 0.4, duration: 450 });
  }, []);

  /** ✕ — 이 구간에서는 다시 띄우지 않는다(다시 당겼다 나오면 그때는 알린다). */
  const dismissPinToast = useCallback(() => {
    toastDoneRef.current = true;
    setToastIn(false);
    setPinToast(null);
  }, []);

  const levelLabel = level === "sido" ? "시 · 도" : level === "sgg" ? "시 · 군 · 구" : "읍 · 면 · 동";
  const pinLoadingLabel =
    propertyType === "offi"
      ? "오피스텔 불러오는 중"
      : propertyType === "villa"
        ? "빌라 · 다가구 불러오는 중"
        : propertyType === "rh"
          ? "빌라 · 연립 불러오는 중"
          : propertyType === "sh"
            ? "단독 · 다가구 불러오는 중"
            : "아파트 단지 불러오는 중";
  const pinHiddenTitle =
    propertyType === "offi"
      ? "이 배율에서는 오피스텔이 보이지 않습니다"
      : propertyType === "villa"
        ? "이 배율에서는 빌라 · 다가구가 보이지 않습니다"
        : propertyType === "rh"
          ? "이 배율에서는 빌라 · 연립이 보이지 않습니다"
          : propertyType === "sh"
            ? "이 배율에서는 단독 · 다가구가 보이지 않습니다"
            : "이 배율에서는 아파트가 보이지 않습니다";
  const pinViewLabel =
    propertyType === "offi"
      ? "오피스텔 보기"
      : propertyType === "villa"
        ? "빌라 · 다가구 보기"
        : propertyType === "rh"
          ? "빌라 보기"
          : propertyType === "sh"
            ? "단독 · 다가구 보기"
            : "아파트 보기";
  const levelText = showsApartmentZoom(zoom) ? pinViewLabel : `${levelLabel} 범위`;

  /*
    단계가 **바뀐 순간**에만 위 가운데로 띄우고 스스로 사라진다.

    한 박자 뒤(`requestAnimationFrame`)에 보이게 하는 것은, 그려 넣자마자 보이게 하면
    브라우저가 처음 상태를 그리지 않아 **스르르 나타나는 전환이 통째로 생략**되기 때문이다
    (아래 핀 토스트와 같은 방법).
  */
  useEffect(() => {
    if (levelText === levelShownRef.current) return undefined;
    levelShownRef.current = levelText;
    setLevelToast(levelText);
    const raf = requestAnimationFrame(() => setLevelToastIn(true));
    const fadeOut = setTimeout(() => setLevelToastIn(false), LEVEL_TOAST_MS);
    const remove = setTimeout(() => setLevelToast(null), LEVEL_TOAST_MS + 320);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(fadeOut);
      clearTimeout(remove);
    };
  }, [levelText]);

  /*
    **그림판 높이가 바뀌어도 보이던 자리가 그대로이게 한다**(2026-12-02 사용자 지적:
    "헤더를 접고 편 뒤 지도가 이동되는 게 부자연스럽다").

    OpenLayers 는 그림판 크기가 바뀌면 **보던 지점을 그림판 한가운데에 다시 맞춘다.**
    그래서 높이만 바뀌어도 지도가 위아래로 툭 튄다 — 높이가 h0 에서 h1 로 바뀌면 내용이
    위를 기준으로 **(h1 - h0) / 2 만큼 아래로** 밀린다. 그만큼 중심을 되돌리면 튀지 않고,
    지도는 헤더와 **같은 만큼만** 함께 움직인다.

    높이를 잴 때는 `clientHeight` 를 쓴다 — 바깥이 잘라 낸 뒤의 크기가 아니라 그림판
    자신의 크기여야 OpenLayers 가 쓰는 값과 같다.
  */
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    const nextHeight = el.clientHeight;
    const prevHeight = canvasHeightRef.current;
    /*
      **높이는 지도가 아직 없어도 적어 둔다.** 처음 그릴 때는 지도가 다른 곳에서 만들어져
      여기서는 `mapRef` 가 비어 있는데, 그때 적지 않고 넘어가면 **첫 접기의 보정이 통째로
      빠진다**(2026-12-02 실측: 지도가 34.5px 내려앉았다).
    */
    canvasHeightRef.current = nextHeight;
    const map = mapRef.current;
    if (!map || prevHeight == null || !nextHeight || Math.abs(nextHeight - prevHeight) < 1) {
      return;
    }
    map.updateSize();
    const view = map.getView();
    const center = view.getCenter();
    const resolution = view.getResolution();
    if (!center || !resolution) {
      return;
    }
    view.setCenter([center[0], center[1] - ((nextHeight - prevHeight) / 2) * resolution]);
  }, [frozen]);

  /*
    창 크기를 바꾸면 OpenLayers 가 알아서 다시 맞추므로, **적어 둔 높이도 따라 갱신**한다.
    묶여 있는 동안(`frozen`)은 건드리지 않는다 — 그때의 높이는 위에서 정한 값이다.
  */
  useEffect(() => {
    const el = containerRef.current;
    if (!el || frozen || typeof ResizeObserver !== "function") {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      canvasHeightRef.current = el.clientHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [frozen]);

  /*
    오른쪽 클릭(폰은 길게 누르기)으로 출발 · 도착 정하기(2026-12-16).

    - 단지 핀 위에서 열면 **그 단지**가 된다(이름 · 단지 키를 함께 넘겨 도착 줄을 누르면 상세가
      열린다). 빈 자리면 서버에 이름 · 주소를 묻는다(TMAP 주소 변환). 묻는 동안에도 고를 수 있다.
    - **폰은 길게 누르기를 직접 잰다.** 아이폰 사파리는 contextmenu 를 보내지 않고, 안드로이드는
      보낸다 — 둘이 겹치지 않게 터치 뒤 잠깐 동안의 contextmenu 는 버린다.
    - 지도를 옮기거나 누르거나 Esc 를 누르면 닫는다.
  */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    const viewport = map.getViewport();
    let lastTouchAt = 0;
    let pressTimer = null;
    let pressStart = null;
    let pressFired = false;

    const openAt = (clientX, clientY) => {
      if (!mapPickReadyRef.current || !onMapPickRef.current) return false;
      const rect = viewport.getBoundingClientRect();
      const pixel = [clientX - rect.left, clientY - rect.top];
      const coordinate = map.getCoordinateFromPixel(pixel);
      if (!coordinate) return false;
      const pin = map.forEachFeatureAtPixel(pixel, (f) => (f.get("apt_seq") && !f.get("route_order") ? f : null), {
        hitTolerance: 5,
      });
      let base;
      if (pin) {
        const geometry = pin.getGeometry();
        const [lon, lat] = toLonLat(geometry ? geometry.getCoordinates() : coordinate);
        base = { lon, lat, name: pin.get("apt_nm") || "단지", address: pin.get("umd_nm") || "", apt_seq: pin.get("apt_seq") };
      } else {
        const [lon, lat] = toLonLat(coordinate);
        base = { lon, lat, name: "", address: "", loading: true };
      }
      const at = Date.now();
      setPickMenu({ ...base, x: pixel[0], y: pixel[1], w: rect.width, h: rect.height, at });
      if (!pin) {
        fetchRouteAddress(base.lon, base.lat)
          .then((res) => {
            setPickMenu((prev) =>
              prev && prev.at === at
                ? { ...prev, loading: false, name: (res && res.name) || "", address: (res && res.address) || "" }
                : prev
            );
          })
          .catch(() => {
            setPickMenu((prev) => (prev && prev.at === at ? { ...prev, loading: false } : prev));
          });
      }
      return true;
    };

    const onContextMenu = (event) => {
      if (!mapPickReadyRef.current) return; // 꺼져 있으면 브라우저 메뉴를 그대로 둔다
      event.preventDefault();
      if (Date.now() - lastTouchAt < 1200) return; // 길게 누르기로 이미 열었다
      openAt(event.clientX, event.clientY);
    };
    const clearPress = () => {
      if (pressTimer) clearTimeout(pressTimer);
      pressTimer = null;
      pressStart = null;
    };
    const onPointerUp = () => {
      if (pressFired) suppressClickUntilRef.current = Date.now() + 700;
      pressFired = false;
      clearPress();
    };
    const onPointerDown = (event) => {
      if (event.pointerType !== "touch") return;
      clearPress();
      pressFired = false;
      pressStart = [event.clientX, event.clientY];
      pressTimer = setTimeout(() => {
        if (pressStart && openAt(pressStart[0], pressStart[1])) {
          lastTouchAt = Date.now();
          pressFired = true;
        }
        pressTimer = null;
      }, 550);
    };
    const onPointerMove = (event) => {
      if (!pressStart) return;
      if (Math.hypot(event.clientX - pressStart[0], event.clientY - pressStart[1]) > 8) clearPress();
    };
    const onKey = (event) => {
      if (event.key === "Escape") setPickMenu(null);
    };
    const onMoveStart = () => setPickMenu(null);

    viewport.addEventListener("contextmenu", onContextMenu);
    viewport.addEventListener("pointerdown", onPointerDown);
    viewport.addEventListener("pointermove", onPointerMove);
    viewport.addEventListener("pointerup", onPointerUp);
    viewport.addEventListener("pointercancel", clearPress);
    window.addEventListener("keydown", onKey);
    map.on("movestart", onMoveStart);
    return () => {
      clearPress();
      viewport.removeEventListener("contextmenu", onContextMenu);
      viewport.removeEventListener("pointerdown", onPointerDown);
      viewport.removeEventListener("pointermove", onPointerMove);
      viewport.removeEventListener("pointerup", onPointerUp);
      viewport.removeEventListener("pointercancel", clearPress);
      window.removeEventListener("keydown", onKey);
      map.un("movestart", onMoveStart);
    };
  }, []);

  const pickFromMenu = (role) => {
    const menu = pickMenu;
    setPickMenu(null);
    if (!menu || !onMapPickRef.current) return;
    onMapPickRef.current({
      role,
      place: {
        name: menu.name || "지도에서 고른 곳",
        address: menu.name ? menu.address : menu.address || "",
        lon: menu.lon,
        lat: menu.lat,
        apt_seq: menu.apt_seq || undefined,
        from_map: true,
      },
    });
  };

  return (
    <div style={wrapStyle}>
      <div ref={containerRef} style={frozen ? frozenMapStyle : mapStyle} />

      {pickMenu && (
        <div
          style={{
            ...pickMenuStyle,
            // 메뉴가 화면 밖으로 나가지 않게 누른 자리 기준으로 좌우 · 위아래를 고른다
            left: Math.max(8, Math.min(pickMenu.x + 6, pickMenu.w - 244)),
            top: pickMenu.y + 150 > pickMenu.h ? Math.max(8, pickMenu.y - 146) : pickMenu.y + 6,
          }}
          role="menu"
          aria-label="여기를 출발 또는 도착으로"
          onContextMenu={(event) => event.preventDefault()}
        >
          <div style={pickMenuHeadStyle}>
            <span style={pickMenuNameStyle}>
              <span style={pickMenuPinStyle} aria-hidden="true">
                ⌖
              </span>
              {pickMenu.loading ? "주소 확인 중…" : pickMenu.name || "지도에서 고른 곳"}
            </span>
            {!pickMenu.loading && pickMenu.address ? <span style={pickMenuAddrStyle}>{pickMenu.address}</span> : null}
          </div>
          <button type="button" role="menuitem" style={pickMenuItemStyle} onMouseEnter={hoverOn} onMouseLeave={hoverOff} onClick={() => pickFromMenu("origin")}>
            <RouteEndIcon role="origin" size={24} />
            <span style={pickMenuTextStyle}>
              여기서 출발
              <span style={pickMenuSubStyle}>이곳을 출발지로</span>
            </span>
          </button>
          <button type="button" role="menuitem" style={pickMenuItemStyle} onMouseEnter={hoverOn} onMouseLeave={hoverOff} onClick={() => pickFromMenu("dest")}>
            <RouteEndIcon role="dest" size={24} />
            <span style={pickMenuTextStyle}>
              여기로 도착
              <span style={pickMenuSubStyle}>이곳을 도착지로</span>
            </span>
          </button>
        </div>
      )}

      {/*
        지금 보고 있는 단계 — **바뀔 때만 위 가운데에서 잠깐** 알린다(2026-11-25 사용자 요청).

        종전에는 오른쪽 위에 **늘 붙어 있었다.** 단계는 줌을 바꾼 **그 순간에만** 궁금한
        정보인데 자리를 계속 차지했고, 그 자리는 지금 배경지도 고르기가 쓴다.
      */}
      {levelToast && (
        <div
          style={levelToastIn ? levelToastShownStyle : levelToastHiddenStyle}
          role="status"
          aria-live="polite"
        >
          {levelToast}
        </div>
      )}

      {/*
        오른쪽 위 묶음 — **배경지도 고르기 + 그 아래 조건**(2026-11-27 사용자 요청).

        조건은 전에 왼쪽 위 검색창 옆에 있었는데, 검색·내 단지와 나란히 서 있어 **"찾는 것"과
        "거르는 것"이 한 줄에 섞여** 보였다. 지도를 어떻게 볼지 정하는 것(배경지도)과 묶어
        오른쪽에 두면 성격이 같은 것끼리 모인다.

        조건 자체는 App 이 들고 있다(거르기는 화면에서 한다) — 여기서는 **자리만 내준다.**
      */}
      <div style={isPhone ? rightStackPhoneStyle(overlayTop) : rightStackStyle}>
      <div style={baseSwitchStyle} role="group" aria-label="배경지도 고르기">
        {BASE_MAPS.map((item) => {
          const on = baseMap === item.id;
          return (
            <button
              key={item.id}
              type="button"
              style={on ? baseItemOnStyle : baseItemStyle}
              onClick={() => setBaseMap(item.id)}
              aria-pressed={on}
              title={
                item.id === "satellite"
                  ? "위성 영상 + 지명·경계(하이브리드)"
                  : item.id === "terrain"
                    ? "일반 지도 + 음영 기복(Esri)"
                    : "일반 지도"
              }
            >
              {item.thumbShade ? (
                <span style={baseThumbStackStyle}>
                  <img src={item.thumb} alt="" style={baseThumbStyle} loading="lazy" draggable={false} />
                  <img src={item.thumbShade} alt="" style={baseThumbShadeStyle} loading="lazy" draggable={false} />
                </span>
              ) : (
                <img src={item.thumb} alt="" style={baseThumbStyle} loading="lazy" draggable={false} />
              )}
              <span style={on ? baseLabelOnStyle : baseLabelStyle}>{item.label}</span>
            </button>
          );
        })}
      </div>
        {filterSlot && <div style={filterSlotStyle}>{filterSlot}</div>}
      </div>

      {error && <div style={errorBadgeStyle}>{error}</div>}

      {/*
        핀을 받는 중 — 지도 아래 가운데. 같은 자리를 쓰는 핀 안내(`pinToast`)가 떠 있으면 숨긴다.
        핀이 보이지 않는 배율에서는 띄우지 않는다(받을 핀이 없다).
      */}
      {pinLoadingShown && !pinToast && showsApartmentZoom(zoom) && (
        <div style={pinLoadingStyle} role="status" aria-live="polite">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <circle cx="7" cy="7" r="5.5" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
            <path d="M7 1.5 A5.5 5.5 0 0 1 12.5 7" fill="none" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round">
              {/* CSS 키프레임을 쓰지 않는 저장소 규칙 — SVG 자체 애니메이션으로 돌린다 */}
              <animateTransform attributeName="transform" type="rotate" from="0 7 7" to="360 7 7" dur="0.8s" repeatCount="indefinite" />
            </path>
          </svg>
          {pinLoadingLabel}
        </div>
      )}

      {/* 핀 준비 상태 — "핀이 없다"와 "좌표를 아직 못 받았다"는 다른 이야기다 */}
      {pinInfo && !pinInfo.ready && pinInfo.reason !== "UNSUPPORTED" && (
        <div style={pinNoticeStyle}>
          <strong style={{ display: "block", marginBottom: "0.15rem" }}>
            {propertyType === "offi"
              ? "오피스텔 핀 준비 중"
              : propertyType === "villa" || propertyType === "rh" || propertyType === "sh"
                ? "빌라 · 다가구 핀 준비 중"
                : "아파트 핀 준비 중"}
          </strong>
          {pinInfo.reason === "NO_TABLE"
            ? "단지 좌표 표를 만들면 수집이 시작됩니다."
            : `좌표 받은 단지 ${formatCount(pinInfo.geocoded)} / ${formatCount(pinInfo.total)}개`}
          <span style={pinNoticeSubStyle}>
            실거래 원천에 좌표가 없어 주소로 따로 받고 있습니다. 지금은 지역 경계로 시세를 봅니다.
          </span>
        </div>
      )}

      {/*
        핀이 사라지는 줌으로 넘어간 순간 알려 주는 토스트(2026-11-11 사용자 요청).
        종전에는 오른쪽 위에 같은 문장이 **줌이 낮은 동안 계속** 붙어 있어, 지역 시세를 보려고
        일부러 줌아웃한 사람에게도 잔소리처럼 남았다. 지금은 **넘어간 순간 한 번** 뜨고
        스스로 사라진다. 버튼을 누르면 핀이 보이는 배율까지 당겨 준다.
        길찾기 · 동선을 보는 동안에는 띄우지 않는다(2026-12-17) — 지도가 경로에 맞춰 저절로
        축소된 것이라 필요 없는 안내이고, 폰에서는 길찾기 카드의 출발 · 도착 줄을 가렸다.
      */}
      {pinToast && !visitRoute && (
        <div style={toastIn ? toastShownStyle : toastHiddenStyle} role="status" aria-live="polite">
          <span style={toastIconStyle} aria-hidden="true">
            {"\u{1F4CD}"}
          </span>
          <span style={toastTextStyle}>
            <strong style={toastTitleStyle}>{pinHiddenTitle}</strong>
            지금은 <b>{levelLabel}</b> 범위입니다 — 지역별 시세는 왼쪽에서 볼 수 있습니다.
          </span>
          <button type="button" style={toastActionStyle} onClick={zoomToPins}>
            {pinViewLabel}
          </button>
          <button type="button" style={toastCloseStyle} onClick={dismissPinToast} aria-label="닫기">
            ✕
          </button>
        </div>
      )}

      {hovered && (
        <div style={tooltipStyle}>
          <strong>{hovered.apt_nm || hovered.name}</strong>
          <span style={tooltipSubStyle}>
            {hovered.apt_nm
              ? describePin(hovered)
              : hovered.deal_count > 0
                ? `${formatCount(hovered.deal_count)}건 · 평균 ${formatManwon(hovered.avg_amount)}`
                : "이 기간 거래 없음"}
          </span>

          {/*
            **메모를 지도에서 바로 읽는다**(2026-11-25 사용자 요청). 종전에는 메모가 있다는
            사실만 알 수 있고 내용을 보려면 단지를 열어야 했다 — 지도를 훑으며 "여기 뭐라고
            적었더라" 를 확인할 수가 없었다. 이미 떠 있는 설명 상자에 이어 붙이면 새 창을
            띄우지 않아도 된다(핀을 가리지도 않는다).
            서버에 다시 묻지 않는다 — 메모 본문은 화면이 이미 들고 있다(App 의 `memberMarks`).
          */}
          {hovered.apt_seq && memberMarks && memberMarks.favorites[hovered.apt_seq] && (
            <span style={tooltipFavStyle}>★ 관심 단지</span>
          )}
        </div>
      )}

      {/* 메모 쪽지 — 핀 옆에 붙는다. 마우스를 막지 않도록 `pointerEvents: none` 이다
          (막으면 쪽지 위에서 hover 가 끊겨 쪽지가 깜빡인다). */}
      {notePeek && (
        <div style={notePeekStyle(notePeek)}>
          <span style={notePeekHeadStyle}>
            {notePeek.favorite && <span style={notePeekStarStyle}>★</span>}
            {notePeek.aptNm}
          </span>
          {notePeek.review && (
            <span style={notePeekReviewStyle}>
              {notePeek.review.score_avg != null && (
                <b style={notePeekScoreStyle}>★ {Number(notePeek.review.score_avg).toFixed(1)}</b>
              )}
              {notePeek.review.visit_date ? ` ${notePeek.review.visit_date} 방문` : " 임장 기록"}
              {notePeek.review.remark ? ` · ${notePeek.review.remark}` : ""}
            </span>
          )}
          {notePeek.note && <span style={notePeekBodyStyle}>{notePeek.note}</span>}
        </div>
      )}

      {/*
        누른 주변시설의 정보 창(2026-11-27). 지도 서비스에서 시설을 눌렀을 때와 같은 내용
        (종류 아이콘 · 이름)이다. **점 위에 뜨고** 닫기 단추가 있다.
      */}
      {facilityPick && (
        <div
          style={facilityCardStyle(
            facilityPick,
            cardShift,
            streamWidth,
            containerRef.current
              ? { w: containerRef.current.clientWidth, h: containerRef.current.clientHeight }
              : null
          )}
        >
          {/*
            **머리말이 손잡이다**(2026-12-01 사용자 요청). 본문까지 손잡이로 쓰면 주소를
            긁어 복사할 수 없고, 영상 위에서는 재생 단추를 누를 수 없다.
          */}
          <div style={facilityCardHeadStyle} onPointerDown={startCardDrag("move")}>
            <img
              src={FACILITY_ICONS[facilityPick.kind]}
              alt=""
              style={facilityCardIconStyle}
              draggable={false}
            />
            {/* 머리말은 지도 서비스와 같이 "<종류> 정보" — 이름은 아래 표의 첫 줄에 들어간다 */}
            <span style={facilityCardTitleStyle}>{facilityLabel(facilityPick.kind)} 정보</span>
            <button
              type="button"
              style={facilityCardCloseStyle}
              // 닫기 단추 위에서는 끌기가 시작되지 않게 한다
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => setFacilityPick(null)}
              aria-label="닫기"
              title="닫기"
            >
              ✕
            </button>
          </div>

          {/*
            세부 항목 — 지도 서비스의 시설 팝업과 **같은 내용**이다(주소·전화번호 등).
            **값이 없는 줄은 그리지 않는다** — "정보 없음" 이 늘어선 상자는 읽을 것이 없다.
          */}
          {facilityPick.info && (
            <dl style={facilityInfoListStyle}>
              {Object.keys(facilityPick.info)
                .filter((key) => {
                  const value = facilityPick.info[key];
                  return value != null && String(value).trim() !== "";
                })
                .map((key) => (
                  <div key={key} style={facilityInfoRowStyle}>
                    <dt style={facilityInfoKeyStyle}>{key}</dt>
                    <dd style={facilityInfoValStyle}>{String(facilityPick.info[key])}</dd>
                  </div>
                ))}
            </dl>
          )}

          {/*
            CCTV 는 **그 자리에서 영상을 튼다**(2026-12-01 사용자 요청). 지도 서비스의 CCTV
            팝업과 같다 — 주소를 글로 적어 주면 눌러서 나가야 하고, 그 주소는 두 시간이면
            만료돼 나중에 쓸 수도 없다. 창을 닫으면 `FacilityStream` 이 연결을 끊는다.
          */}
          {facilityPick.stream && (
            <>
              <FacilityStream url={facilityPick.stream} />
              {/*
                오른쪽 아래 모서리를 끌면 **가로만** 넓어진다 — 세로는 영상 비율(3:2)이
                정하므로, 양쪽을 다 받으면 비율이 틀어져 검은 띠가 생긴다.
              */}
              <div
                style={facilityResizeStyle}
                onPointerDown={startCardDrag("resize")}
                title="끌어서 크기 조절"
                aria-hidden="true"
              />
            </>
          )}
        </div>
      )}

    </div>
  );
}

export default EstateMap;

/** 색 범위를 그때그때 데이터로 정한다 — 전국과 한 동은 금액대가 완전히 다르다. */
function applyColorRange(features, setRange) {
  const amounts = features
    .map((f) => Number(f.get("avg_amount")))
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (amounts.length === 0) return;
  // 양 끝 값에 색이 휘둘리지 않게 10~90% 구간을 쓴다
  const low = amounts[Math.floor(amounts.length * 0.1)];
  const high = amounts[Math.floor(amounts.length * 0.9)];
  setRange({ min: low, max: high > low ? high : low + 1 });
}

/** 기다리던 "이 지역으로 가자" 요청을 그 단계 경계가 도착한 뒤에 적용한다. */
function applyPendingFocus(pendingRef, map, source) {
  const pending = pendingRef.current;
  if (!pending || !map) return;
  let target = null;
  source.forEachFeature((feature) => {
    if (!target && feature.get("code") === pending.code) target = feature;
  });
  if (!target) return;
  const geometry = target.getGeometry();
  if (geometry) {
    map.getView().fit(geometry.getExtent(), {
      padding: [60, 60, 60, 60],
      duration: 420,
      maxZoom: pending.level === "emd" ? 15 : 13,
    });
  }
  pendingRef.current = null;
}

function describePin(props) {
  const parts = [];
  // **매매가 없는 단지**(전국 3,053개 · 2026-11-24 부터 핀에 올라온다)는 전월세 금액을 적고
  // "매매 거래 없음"을 분명히 밝힌다 — 안 적으면 보증금을 매매가로 읽는다.
  if (props.trade_available === false) {
    const deposit = Number(props.main_deposit);
    const monthly = Number(props.main_monthly_rent);
    if (props.main_pyeong && (deposit > 0 || monthly > 0)) {
      parts.push(
        monthly > 0
          ? `${props.main_pyeong}평 월세 ${formatManwon(deposit)}/${formatCount(Math.round(monthly))}만`
          : `${props.main_pyeong}평 전세 ${formatManwon(deposit)}`
      );
    }
    if (props.rent_count) parts.push(`전월세 ${formatCount(props.rent_count)}건`);
    parts.push("매매 거래 없음");
  } else {
    if (props.main_pyeong && props.main_avg_amount) {
      parts.push(`${props.main_pyeong}평 ${formatManwon(props.main_avg_amount)}`);
    }
    if (props.avg_amount) parts.push(`평균 ${formatManwon(props.avg_amount)}`);
    if (props.deal_count) parts.push(`${formatCount(props.deal_count)}건`);
  }
  if (props.area_min) {
    parts.push(
      props.area_max && props.area_max !== props.area_min
        ? `전용 ${props.area_min}~${props.area_max}㎡`
        : `전용 ${props.area_min}㎡`
    );
  }
  return parts.length > 0 ? parts.join(" · ") : "이 기간 거래 없음";
}

/** 금액이 높을수록 진한 파랑. 거래가 없는 지역은 회색으로 둔다(0원으로 칠하면 "가장 싼 곳"처럼 보인다). */
function colorFor(value, range) {
  if (!value || !range.max) return "rgba(148, 163, 184, 0.28)";
  const ratio = Math.max(0, Math.min(1, (value - range.min) / (range.max - range.min)));
  const light = 92 - ratio * 52; // 92% → 40%
  return `hsla(217, 85%, ${light}%, 0.62)`;
}

function regionStyle(feature, range) {
  const amount = Number(feature.get("avg_amount"));
  const name = feature.get("name") || "";
  // 지역 이름 아래에 평균가를 붙인다 — 색만으로는 "얼마인지"를 알 수 없다
  const label = amount > 0 ? `${name}\n${formatManwonShort(amount)}` : name;
  return new Style({
    fill: new Fill({ color: colorFor(amount, range) }),
    stroke: new Stroke({ color: "rgba(30, 64, 175, 0.5)", width: 1.2 }),
    text: new Text({
      text: label,
      font: "600 12px system-ui, sans-serif",
      lineHeight: 1.25,
      fill: new Fill({ color: "#0f172a" }),
      stroke: new Stroke({ color: "rgba(255,255,255,0.9)", width: 3.5 }),
      overflow: true,
    }),
  });
}

/**
 * 단지 테두리. 호갱노노처럼 **윤곽은 또렷하게, 안쪽은 아주 옅게** 칠한다 —
 * 진하게 채우면 그 위의 가격 라벨과 배경 지도가 가려진다.
 *
 * <p><b>안쪽에 그 단지가 차지하는 넓이를 적는다</b>(2026-10-21). 테두리만 보면 "넓다/좁다"는
 * 알겠는데 얼마인지는 알 수 없어, 서버가 테두리와 함께 준 `area_m2` 를 적는다. 지도 라벨은
 * 좁으므로 "1.2만㎡" 로 줄이고, 정확한 값(㎡·평)은 왼쪽 상세 패널에 적는다.
 */
/*
  임장 동선 모양(2026-12-16). 점선은 흰 밑줄 위에 파란 점선을 얹어 어느 배경지도(위성·지형)에서도
  보이게 한다. 번호 핀은 파란 원에 흰 숫자다 — 가격 말풍선(사각)과 모양이 달라 섞여 읽히지 않는다.
*/
/*
  선 색은 사이트 색을 쓴다(2026-12-16 사용자 요청: "선의 색을 사이트의 색채와 어울리는 색으로").
  헤더 · 카드의 **남색 테두리** 안에 **밝은 파랑 속**을 넣는다 — 지도 단지 말풍선(남색 + 흰 테두리)과
  같은 짜임이라 한 화면에서 한 벌로 읽힌다. 바깥의 옅은 흰 테가 밝은 지도에서도 선을 띄운다.
*/
// 직선(길을 못 찾았거나 직선을 골랐을 때) — 남색 점선
const ROUTE_LINE_STYLE = [
  new Style({ stroke: new Stroke({ color: "rgba(255, 255, 255, 0.85)", width: 6, lineCap: "round" }) }),
  new Style({ stroke: new Stroke({ color: ROUTE_NAVY, width: 3, lineDash: [2, 7], lineCap: "round" }) }),
];
// 실제 길 — 흰 테 · 남색 테두리 · 밝은 파랑 속(점선 직선과 한눈에 갈린다)
const ROUTE_ROAD_STYLE = [
  new Style({
    stroke: new Stroke({ color: "rgba(255, 255, 255, 0.75)", width: 11, lineCap: "round", lineJoin: "round" }),
  }),
  new Style({ stroke: new Stroke({ color: ROUTE_NAVY, width: 8, lineCap: "round", lineJoin: "round" }) }),
  new Style({ stroke: new Stroke({ color: ROUTE_SKY, width: 4, lineCap: "round", lineJoin: "round" }) }),
];
// 대중교통(2026-12-17) — 걷는 구간은 촘촘한 남색 점선, 탄 구간은 흰 테 + 버스(초록) · 지하철(파랑)
const ROUTE_WALK_STYLE = [
  new Style({ stroke: new Stroke({ color: "rgba(255, 255, 255, 0.85)", width: 6, lineCap: "round" }) }),
  new Style({ stroke: new Stroke({ color: ROUTE_NAVY, width: 3.5, lineDash: [1, 7], lineCap: "round" }) }),
];
const rideStyles = {};
function rideStyle(kind) {
  if (!rideStyles[kind]) {
    rideStyles[kind] = [
      new Style({
        stroke: new Stroke({ color: "rgba(255, 255, 255, 0.85)", width: 10, lineCap: "round", lineJoin: "round" }),
      }),
      new Style({
        stroke: new Stroke({ color: RIDE_COLORS[kind] || RIDE_COLORS.bus, width: 6, lineCap: "round", lineJoin: "round" }),
      }),
    ];
  }
  return rideStyles[kind];
}
function stationStyle(feature) {
  const kind = feature.get("route_station");
  return new Style({
    image: new CircleStyle({
      radius: 5,
      fill: new Fill({ color: "#ffffff" }),
      stroke: new Stroke({ color: RIDE_COLORS[kind] || RIDE_COLORS.bus, width: 3 }),
    }),
    text: new Text({
      text: feature.get("station_name") || "",
      offsetY: -14,
      font: "700 11px 'Pretendard','Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif",
      fill: new Fill({ color: "#0f1f3d" }),
      stroke: new Stroke({ color: "rgba(255, 255, 255, 0.95)", width: 3.5 }),
    }),
    zIndex: 110,
  });
}
const routePointStyles = {};
function routeStyle(feature) {
  if (feature.get("route_walk")) return ROUTE_WALK_STYLE;
  if (feature.get("route_ride")) return rideStyle(feature.get("route_ride"));
  if (feature.get("route_station")) return stationStyle(feature);
  if (feature.get("route_road")) return ROUTE_ROAD_STYLE;
  if (feature.get("route_line")) return ROUTE_LINE_STYLE;
  const order = feature.get("route_order");
  const end = feature.get("route_end");
  if (end) {
    /*
      길찾기의 출발 · 도착(2026-12-16 사용자 요청: "출, 도 말고 출발, 도착으로", "아이콘이 있던
      세련된 UI 로"). 아이콘이 든 이름표가 위에 뜨고 꼬리가 실제 자리(점)를 가리킨다.
      경로 레이어(12)가 단지 말풍선(10)보다 위라 이름표가 가려지지 않는다.
    */
    if (!routePointStyles[end]) {
      // 배지 + 이름표 + 꼬리 + 점을 한 장의 SVG 로 그린다(RouteEndIcon.js) — 카드 · 메뉴와 같은 그림이다
      routePointStyles[end] = new Style({
        image: new Icon({
          src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(routeMarkerSvg(end)),
          anchor: ROUTE_MARKER_ANCHOR,
          anchorXUnits: "pixels",
          anchorYUnits: "pixels",
          size: ROUTE_MARKER_SIZE,
          declutterMode: "none",
        }),
        zIndex: end === "dest" ? 121 : 120,
      });
    }
    return routePointStyles[end];
  }
  const styleKey = String(order);
  if (!routePointStyles[styleKey]) {
    const rank = Number(order);
    routePointStyles[styleKey] = new Style({
      image: new CircleStyle({
        radius: 14,
        fill: new Fill({ color: "#2563eb" }),
        stroke: new Stroke({ color: "#ffffff", width: 3 }),
      }),
      text: new Text({
        text: String(order),
        font: "700 13px system-ui, sans-serif",
        fill: new Fill({ color: "#ffffff" }),
      }),
      zIndex: Number.isFinite(rank) ? 100 - rank : 100,
    });
  }
  return routePointStyles[styleKey];
}

function boundaryStyle(feature) {
  const area = Number(feature.get("area_m2"));
  const label = area > 0 ? formatAreaShort(area) : "";
  return new Style({
    stroke: new Stroke({ color: "#f97316", width: 2.5 }),
    fill: new Fill({ color: "rgba(249, 115, 22, 0.12)" }),
    text: label
      ? new Text({
          text: label,
          font: "700 12px system-ui, sans-serif",
          // 가운데는 선택된 단지의 말풍선과 겹치기 쉬워 조금 아래에 적는다
          offsetY: 16,
          fill: new Fill({ color: "#9a3412" }),
          stroke: new Stroke({ color: "rgba(255,255,255,0.92)", width: 3.5 }),
          overflow: true,
        })
      : undefined,
  });
}

/**
 * 마커에 적을 두 줄 — <b>위에 대표 평형, 아래에 그 평형의 평균가</b>.
 *
 * <p>한 줄로 "32평 18.5억"처럼 붙여 쓰면 평수와 금액의 경계가 애매해 한 덩어리로 읽힌다.
 * 그래서 평형을 작게 위에, 금액을 굵게 아래에 둔다.
 *
 * <p>대표 평형은 서버가 그 기간에 **거래가 가장 많은 평형**으로 골라 보낸다(`main_pyeong`).
 * 단지 전체 평균(`avg_amount`)만 적으면 평형이 섞인 숫자라 "이 단지 이 평수가 얼마"로 읽히지
 * 않는다. 평형이 없는(거래가 없는) 단지는 금액만, 금액도 없으면 단지 이름을 적는다.
 */
function pinLabel(feature) {
  const aptSeq = String(feature.get("apt_seq") || "");
  const isSh = /-S/.test(aptSeq);
  const pyeong = Number(feature.get("main_pyeong"));
  const pyeongText = Number.isFinite(pyeong) && pyeong > 0 ? `${pyeong}평` : "";
  const umdNm = feature.get("umd_nm") || "";

  // **매매가 없는 단지는 전월세 금액을 적는다**(2026-11-24). 윗줄에 "전세"/"월세"를 함께 적고
  // 말풍선 색도 달리한다(`rent: true`) — 같은 모양·같은 색에 숫자만 다르면 매매가로 읽힌다.
  if (feature.get("trade_available") === false) {
    const deposit = Number(feature.get("main_deposit"));
    const monthly = Number(feature.get("main_monthly_rent"));
    if (deposit > 0 || monthly > 0) {
      const jeonse = !(monthly > 0);
      return {
        // 월세는 "보증금/월세"로 붙여 적는다 — 보증금만 적으면 월세 단지가 싸 보인다
        top: isSh
          ? [umdNm, "단독·다가구", jeonse ? "전세" : "월세"].filter(Boolean).join(" ")
          : [pyeongText, jeonse ? "전세" : "월세"].filter(Boolean).join(" "),
        main: jeonse
          ? formatManwonShort(deposit)
          : `${deposit > 0 ? formatManwonShort(deposit) : "0"}/${Math.round(monthly).toLocaleString()}`,
        rent: true,
      };
    }
    return { top: "", main: feature.get("apt_nm") || "", rent: true };
  }

  // 단독·다가구(-S)는 법정동 대표 핀이므로 윗줄에 동 이름·구분을, 아래줄에 동 전체 평균 매매가를 적는다.
  const amount = isSh
    ? Number(feature.get("avg_amount")) || Number(feature.get("main_avg_amount"))
    : Number(feature.get("main_avg_amount")) || Number(feature.get("avg_amount"));
  const price = amount > 0 ? formatManwonShort(amount) : "";
  if (price) {
    return { top: isSh ? [umdNm, "단독·다가구"].filter(Boolean).join(" ") : pyeongText, main: price };
  }
  return { top: "", main: feature.get("apt_nm") || "" };
}

/** 글자 폭을 재는 캔버스(한 번만 만든다). 한글·숫자가 섞여 글자 수로 가늠하면 말풍선이 어긋난다. */
let measureCtx = null;
const MARKER_FONT_FAMILY = "system-ui, -apple-system, 'Malgun Gothic', sans-serif";
const MARKER_MAIN_SIZE = 13;
// 가 본 단지의 ★점수 — 금액보다 한 단 작게(주인공은 금액이다)
const MARKER_REVIEW_SIZE = 11;
const MARKER_TOP_SIZE = 10.5;

function measureLabel(text, size, weight) {
  if (!measureCtx && typeof document !== "undefined") {
    measureCtx = document.createElement("canvas").getContext("2d");
  }
  if (!measureCtx) return text.length * size * 0.68; // 캔버스를 못 쓰는 환경에서는 대략 잡는다
  measureCtx.font = `${weight} ${size}px ${MARKER_FONT_FAMILY}`;
  return measureCtx.measureText(text).width;
}

function escapeXml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * 말풍선 오른쪽 끝에 붙는 <b>내 표시</b>(2026-11-25 사용자 요청: "관심·메모 남긴 단지를 지도에서도").
 *
 * <p><b>왜 글자 옆인가.</b> 모서리에 띄우면 말풍선 밖으로 나가 잘리거나 옆 말풍선과 겹친다.
 * 글자 뒤에 칸을 만들어 넣으면 말풍선이 그만큼만 넓어지고 겹침·잘림이 생기지 않는다.
 *
 * <p>별은 글리프(★)를 쓰고 메모는 <b>그려서</b> 쓴다 — ✎ 같은 기호는 없는 글꼴이 많아
 * 두부(□)로 보일 수 있다. 별(U+2605)은 어느 글꼴에나 있다.
 */
function noteGlyph(cx, cy, color, lineColor) {
  const x = cx - 4;
  const y = cy - 5;
  return (
    `<rect x="${x}" y="${y}" width="8" height="10" rx="1.4" fill="${color}"/>` +
    `<rect x="${x + 1.8}" y="${y + 2.2}" width="4.4" height="1.1" fill="${lineColor}"/>` +
    `<rect x="${x + 1.8}" y="${y + 4.4}" width="4.4" height="1.1" fill="${lineColor}"/>` +
    `<rect x="${x + 1.8}" y="${y + 6.6}" width="2.6" height="1.1" fill="${lineColor}"/>`
  );
}

/** 쪽지 폭(px). 자리를 계산할 때와 그릴 때가 같아야 해서 한 곳에 둔다. */
const NOTE_PEEK_WIDTH = 236;

/**
 * 고를 수 있는 배경지도(2026-11-25 사용자 요청).
 *
 * <p><b>미리보기는 그림 파일이 아니라 진짜 타일이다</b> — 같은 자리(서울 도심, z12)를 서비스마다
 * 한 장씩 받아 보여 준다. 그림을 따로 그려 넣으면 실제 지도와 달라지고(색을 바꾸면 또 어긋난다),
 * 이 저장소는 이미지 파일을 들이지 않는 구성이다.
 *
 * <p><b>지형은 VWorld 가 주지 않는다.</b> `2d/terrain` 은 404 이고 2D 서비스에는 Base · Satellite ·
 * Hybrid · midnight 뿐이다(2026-11-25 직접 확인). 그래서 지형은 <b>VWorld 일반 지도 위에 Esri 음영
 * 기복도(World_Hillshade)를 곱하기로 겹친 것</b>이다(2026-12-17). 아래 `terrain` 레이어 설명 참고.
 * <b>음영은 국외 서버라 조금 느리다</b> — 기본값으로 두지 말 것.
 *
 * <p>위성은 <b>하이브리드(지명·경계)를 함께 켠다</b> — 위성만 보면 어디가 어디인지 알 수 없다.
 */
const BASE_MAPS = [
  {
    id: "common",
    label: "일반",
    thumb: "https://xdworld.vworld.kr/2d/Base/service/12/3492/1586.png",
  },
  {
    id: "satellite",
    label: "위성",
    thumb: "https://xdworld.vworld.kr/2d/Satellite/service/12/3492/1586.jpeg",
  },
  {
    id: "terrain",
    label: "지형",
    // 미리보기도 지도와 같게 일반 지도 위에 음영을 곱해 겹친다(`thumbShade`)
    thumb: "https://xdworld.vworld.kr/2d/Base/service/12/3492/1586.png",
    thumbShade:
      "https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/12/1586/3492",
  },
];

function buildBaseLayers() {
  return {
    common: new TileLayer({
      source: new XYZ({
        // 지도 서비스(sj-lab-mapservice)와 같은 배경 타일
        url: "https://xdworld.vworld.kr/2d/Base/service/{z}/{x}/{y}.png",
        crossOrigin: "anonymous",
        attributions: "VWorld",
        maxZoom: 19,
      }),
    }),
    satellite: new TileLayer({
      source: new XYZ({
        url: "https://xdworld.vworld.kr/2d/Satellite/service/{z}/{x}/{y}.jpeg",
        crossOrigin: "anonymous",
        attributions: "VWorld",
        maxZoom: 19,
      }),
    }),
    // 위성 위에 얹는 지명·경계. 배경이 아니라 **덧칠**이라 위성일 때만 함께 켠다.
    hybrid: new TileLayer({
      source: new XYZ({
        url: "https://xdworld.vworld.kr/2d/Hybrid/service/{z}/{x}/{y}.png",
        crossOrigin: "anonymous",
        maxZoom: 19,
      }),
    }),
    /*
      지형 — **일반 지도 위에 음영 기복도를 곱해 겹친다**(2026-12-17 사용자 지적: "어느 정도 줌인하면
      Map data not yet available 로 나오고 타일이 안 뜬다").

      그 전에는 Esri `World_Topo_Map` 을 통째로 썼는데 **한국은 13배율까지만 자료가 있다**
      (2026-12-17 서울 · 부산 · 제주 · 대전 · 강원에서 배율별로 받아 확인 — 14배율부터 다섯 곳 모두
      같은 2KB "자료 없음" 그림). 아파트 핀은 그보다 훨씬 당겨야 보이므로 13배율 그림을 늘려 쓰면
      16배 넘게 확대돼 뭉개진다. 그 전의 OpenTopoMap 은 타일 대신 HTML("Human verification")을 준다.

      그래서 **바탕은 VWorld 일반 지도**(19배율까지 지명 · 도로 선명)이고, 그 위에 **Esri
      `Elevation/World_Hillshade`** 를 얹는다. 음영은 한국도 **16배율까지 실제 자료**가 있고 그 위로는
      `maxZoom: 16` 이라 OpenLayers 가 16배율 그림을 늘려 쓴다(음영은 늘려도 거의 티가 안 난다).
      **`maxZoom` 을 19 로 올리지 말 것** — 17배율부터 "자료 없음" 그림이 다시 깔린다.
      - 평지는 거의 흰색이라 **곱하기(multiply)** 로 겹치면 평지는 그대로, 산만 그늘이 진다.
        레이어가 한 캔버스를 같이 쓰므로 그릴 때만 합성 방식을 바꾸고 끝나면 되돌린다(OpenLayers
        "layer blending" 예제와 같은 방식). 되돌리지 않으면 위의 경계 · 핀까지 곱하기로 그려진다.
      - **주소 순서가 `{z}/{y}/{x}`** 다(VWorld 와 x · y 가 바뀌어 있다).
      - 타일을 확인할 때는 상태 코드가 아니라 **내용**을 볼 것 — 자료가 없는 곳도 200 + 그림이다.
    */
    terrain: (() => {
      const layer = new TileLayer({
        source: new XYZ({
          url:
            "https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}",
          crossOrigin: "anonymous",
          attributions: "Esri · USGS · NOAA",
          maxZoom: 16,
        }),
      });
      layer.on("prerender", (event) => {
        if (event.context) event.context.globalCompositeOperation = "multiply";
      });
      layer.on("postrender", (event) => {
        if (event.context) event.context.globalCompositeOperation = "source-over";
      });
      return layer;
    })(),
  };
}

/** 고른 배경지도만 켠다. 위성이면 하이브리드를 함께 켠다. */
function applyBaseMap(layers, id) {
  if (!layers) return;
  // 지형도 바탕은 일반 지도다 — 음영(terrain)만 그 위에 곱해 겹친다
  layers.common.setVisible(id === "common" || id === "terrain");
  layers.satellite.setVisible(id === "satellite");
  layers.hybrid.setVisible(id === "satellite");
  layers.terrain.setVisible(id === "terrain");
}

/**
 * 말풍선이 좌표 위로 솟은 높이(px)와 쪽지가 차지할 수 있는 최대 높이.
 *
 * <p>말풍선은 꼬리 끝이 단지 좌표를 가리키므로(`anchor: [0.5, 1]`) <b>좌표에서 위쪽으로</b>
 * 두 줄짜리 45px 까지 올라간다. 쪽지를 그보다 위(또는 좌표 아래)에 두어야 핀을 덮지 않는다.
 * 쪽지 높이는 머리말 + 본문 6줄 + 여백이 최대치다.
 */
const MARKER_RISE = 46;
const NOTE_PEEK_MAX_HEIGHT = 150;

/**
 * 가리키고 있는 핀에 메모가 있으면 <b>그 핀 위에 띄울 쪽지</b>의 내용과 자리를 만든다.
 *
 * <p><b>핀을 덮지 않는 것이 첫째다</b>(2026-11-25 사용자 지적). 처음에는 핀 오른쪽
 * (`+14px`)에 두었는데 말풍선 폭이 84~101px 이라 <b>그 안에 들어가</b> 가격을 가렸다.
 * 말풍선은 좌표를 중심으로 좌우로 벌어지고 위로 솟으므로, 옆에 두려면 폭을 알아야 하지만
 * 폭은 글자 수에 따라 달라진다 — 그래서 <b>위아래</b>로 비킨다. 위쪽은 말풍선이 솟은 만큼
 * (46px) 더 올리고, 자리가 없으면 좌표 <b>아래</b>로 내린다(아래는 늘 비어 있다).
 *
 * <p>좌우는 핀을 가운데 두고 양끝에서만 민다 — 쪽지가 지도 밖으로 잘리면 글자가 사라진다.
 *
 * @returns 쪽지 정보 또는 null(메모가 없거나 핀이 아니면)
 */
function peekFor(map, feature, marks) {
  if (!feature || !marks) return null;
  const aptSeq = feature.get("apt_seq");
  if (!aptSeq) return null;
  const note = marks.notes[aptSeq];
  /*
    **메모가 없어도 임장 기록이 있으면 띄운다**(2026-12-02). 말풍선의 ★점수는 "가 봤다" 만
    알려 주므로, 무엇을 보고 그렇게 매겼는지는 쪽지에서 읽는다.
  */
  const review = (marks.reviews && marks.reviews[aptSeq]) || null;
  if (!note && !review) return null;
  const geometry = feature.getGeometry();
  const size = map.getSize();
  if (!geometry || !size) return null;
  const pixel = map.getPixelFromCoordinate(geometry.getCoordinates());
  if (!pixel) return null;

  // 위에 쪽지가 통째로 들어갈 자리가 없으면 아래로 내린다
  const below = pixel[1] - MARKER_RISE - 10 - NOTE_PEEK_MAX_HEIGHT < 0;
  const half = NOTE_PEEK_WIDTH / 2;
  const left = Math.min(Math.max(pixel[0] - half, 8), Math.max(8, size[0] - NOTE_PEEK_WIDTH - 8));
  return {
    aptSeq,
    aptNm: feature.get("apt_nm") || aptSeq,
    favorite: Boolean(marks.favorites[aptSeq]),
    note,
    review,
    left,
    // 위에 둘 때는 쪽지 **아래 끝**을 말풍선 꼭대기에 맞춘다(아래에서 위로 자란다).
    // 높이를 모르므로 CSS 에서 translateY(-100%) 로 뒤집는다 — 글자 수가 달라도 안전하다.
    top: below ? pixel[1] + 10 : pixel[1] - MARKER_RISE - 10,
    below,
  };
}

/**
 * 관심 단지 배지 안의 별 — <b>글꼴이 아니라 좌표로 그린다.</b>
 *
 * <p>★(U+2605) 글자를 쓰면 글꼴마다 크기·중심이 달라 배지 안에서 삐뚤게 앉고, 지도를 이미지로
 * 굽는 환경(SVG → Icon)에서는 글꼴이 없으면 두부(□)가 된다. 좌표로 그리면 어디서나 같다.
 */
function starGlyph(cx, cy, color) {
  const r = 6.2;
  const inner = r * 0.42;
  const points = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? r : inner;
    // -90도에서 시작해 별 꼭짓점이 위를 향하게 한다
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    points.push(
      `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`
    );
  }
  return `<polygon points="${points.join(" ")}" fill="${color}"/>`;
}

/** 말풍선 안의 아파트 글리프(작은 건물 모양). 13px 안에서도 알아볼 수 있게 창문 2개만 둔다. */
function buildingGlyph(cx, cy, fg, bg) {
  const x = cx - 5;
  const y = cy - 5.5;
  return (
    `<path d="M${x} ${y + 11} L${x} ${y + 3.2} L${x + 4.2} ${y + 3.2} L${x + 4.2} ${y}` +
    ` L${x + 10} ${y} L${x + 10} ${y + 11} Z" fill="${fg}"/>` +
    `<rect x="${x + 5.6}" y="${y + 2}" width="1.5" height="1.5" fill="${bg}"/>` +
    `<rect x="${x + 7.8}" y="${y + 2}" width="1.5" height="1.5" fill="${bg}"/>` +
    `<rect x="${x + 1.2}" y="${y + 5.4}" width="1.5" height="1.5" fill="${bg}"/>`
  );
}

/**
 * 말풍선 안의 오피스텔 글리프(고층 타워 빌딩). 아파트 2동 실루엣과 한눈에 구분되도록
 * 세로로 솟은 단일 타워(상단 옥탑 + 2×3 창문 격자)로 그린다.
 */
function officetelGlyph(cx, cy, fg, bg) {
  const x = cx - 4;
  const y = cy - 6;
  return (
    `<rect x="${x + 2.4}" y="${y}" width="3.2" height="1.6" rx="0.5" fill="${fg}"/>` +
    `<rect x="${x}" y="${y + 1.4}" width="8" height="10.6" rx="1" fill="${fg}"/>` +
    `<rect x="${x + 1.6}" y="${y + 3.1}" width="1.7" height="1.5" fill="${bg}"/>` +
    `<rect x="${x + 4.7}" y="${y + 3.1}" width="1.7" height="1.5" fill="${bg}"/>` +
    `<rect x="${x + 1.6}" y="${y + 5.7}" width="1.7" height="1.5" fill="${bg}"/>` +
    `<rect x="${x + 4.7}" y="${y + 5.7}" width="1.7" height="1.5" fill="${bg}"/>` +
    `<rect x="${x + 1.6}" y="${y + 8.3}" width="1.7" height="1.5" fill="${bg}"/>` +
    `<rect x="${x + 4.7}" y="${y + 8.3}" width="1.7" height="1.5" fill="${bg}"/>`
  );
}

/**
 * 말풍선 안의 빌라(연립·다세대) 글리프(박공지붕 저층 주택). 아파트 2동 실루엣·오피스텔 고층 타워와
 * 한눈에 구분되도록 삼각 지붕 + 창문 2개 + 현관문으로 그린다.
 */
function villaGlyph(cx, cy, fg, bg) {
  const x = cx - 5.5;
  const y = cy - 5.5;
  return (
    `<path d="M${cx} ${y} L${x + 11} ${y + 4.8} L${x + 9.4} ${y + 4.8} L${x + 9.4} ${y + 11}` +
    ` L${x + 1.6} ${y + 11} L${x + 1.6} ${y + 4.8} L${x} ${y + 4.8} Z" fill="${fg}"/>` +
    `<rect x="${x + 2.9}" y="${y + 5.7}" width="2" height="1.8" rx="0.3" fill="${bg}"/>` +
    `<rect x="${x + 6.1}" y="${y + 5.7}" width="2" height="1.8" rx="0.3" fill="${bg}"/>` +
    `<rect x="${x + 4.6}" y="${y + 8.3}" width="1.8" height="2.7" fill="${bg}"/>`
  );
}

/**
 * 말풍선 안의 단독·다가구 글리프(굴뚝 달린 단독주택). 빌라(에메랄드)와 구분되도록
 * 따뜻한 앰버 배지 위에 굴뚝 + 넓은 단층 지붕으로 그린다.
 */
function houseGlyph(cx, cy, fg, bg) {
  const x = cx - 5.5;
  const y = cy - 5.5;
  return (
    `<rect x="${x + 7.2}" y="${y + 0.6}" width="1.8" height="3.2" rx="0.3" fill="${fg}"/>` +
    `<path d="M${cx} ${y + 0.4} L${x + 11} ${y + 5.2} L${x + 9.3} ${y + 5.2} L${x + 9.3} ${y + 11}` +
    ` L${x + 1.7} ${y + 11} L${x + 1.7} ${y + 5.2} L${x} ${y + 5.2} Z" fill="${fg}"/>` +
    `<rect x="${x + 3.7}" y="${y + 6.3}" width="3.6" height="2.6" rx="0.4" fill="${bg}"/>`
  );
}

/**
 * 단지 마커 — 호갱노노처럼 <b>아이콘이 달린 말풍선</b>을 SVG 로 그려 쓴다.
 *
 * <p>예전에는 점(CircleStyle) 위에 글자를 얹었다. 글자 배경(`backgroundFill`)은 **각진 네모**라
 * 모서리를 둥글게 할 수도, 꼬리나 아이콘을 넣을 수도 없어 "그냥 점에 숫자"로 보였다. 그래서
 * 말풍선 전체(둥근 몸통 + 아래 꼬리 + 건물 아이콘 + 글자)를 SVG 로 만들어 `Icon` 으로 쓴다.
 * CSS·이미지 파일을 새로 들이지 않는 방법이다(이 저장소는 css 로더가 없다).
 *
 * <p>같은 라벨은 다시 만들지 않고 캐시한다 — 한 화면에 300개가 뜨므로 매번 만들면 느려진다.
 */
const markerCache = new Map();

function markerIcon(label, selected, mark, kind = "apt") {
  const isOffi = kind === "offi";
  const isRh = kind === "rh";
  const isSh = kind === "sh";
  // 전월세만 있는 단지는 같은 모양에 **색만 청록**으로 둔다(2026-11-24) — 모양까지 바꾸면
  // "다른 종류의 지점"으로 보이고, 색이 같으면 보증금을 매매가로 읽는다.
  const rent = Boolean(label.rent);
  const markFav = Boolean(mark && mark.fav);
  const markNote = Boolean(mark && mark.note);
  /*
    **목표가에 닿은 단지**(2026-11-25). 색을 또 하나 늘리지 않고 **오른쪽 위에 빨간 점**을
    찍는다 — 말풍선 색은 이미 네 가지 뜻을 지고 있어(선택·관심·메모·전월세) 다섯 번째 색은
    아무 뜻도 못 가진다. 점은 색 체계와 겹치지 않으면서 "알림이 왔다" 로만 읽힌다.
  */
  const markHit = Boolean(mark && mark.hit);
  /*
    **가 본 단지**(2026-12-02). 색을 또 늘리지 않고 **글자 뒤에 ★점수**를 붙인다 —
    말풍선 색은 이미 네 가지 뜻을 지고 있다(선택·관심·메모·전월세). 점수는 숫자라 색으로
    바꿀 수도 없고, "내가 매긴 것" 이라는 뜻이 ★ 하나로 바로 읽힌다.
    사진만 올려 점수가 없으면 별만 띄운다.
  */
  const reviewScore = mark && mark.review !== null && mark.review !== undefined ? mark.review : null;
  const reviewText = reviewScore === null ? "" : reviewScore > 0 ? `★${reviewScore.toFixed(1)}` : "★";
  // **내 표시·매물 종류도 캐시 키에 넣어야 한다** — 넣지 않으면 전환 뒤에도 옛 말풍선이 그대로 쓰인다
  const kindPrefix = isOffi ? "O:" : isRh ? "R:" : isSh ? "S:" : "A:";
  const key = `${kindPrefix}${selected ? "S" : rent ? "R" : "N"}${markFav ? "F" : ""}${markNote ? "M" : ""}${markHit ? "H" : ""}${reviewText}|${label.top}|${label.main}`;
  const cached = markerCache.get(key);
  if (cached) return cached;

  const twoLines = Boolean(label.top);
  const mainWidth = Math.ceil(measureLabel(label.main, MARKER_MAIN_SIZE, 700));
  const topWidth = twoLines ? Math.ceil(measureLabel(label.top, MARKER_TOP_SIZE, 600)) : 0;
  const textWidth = Math.max(mainWidth, topWidth);
  const bodyHeight = twoLines ? 38 : 28;
  const tailHeight = 7;
  // 왼쪽 여백 + 아이콘 + 간격 + 글자 + 오른쪽 여백
  const badgeRadius = twoLines ? 11 : 9.5;
  const badgeCx = 5 + badgeRadius;
  const textX = badgeCx + badgeRadius + 5;
  // 메모만 있는 단지에는 글자 뒤에 메모지를 하나 더 붙인다(관심은 아래처럼 **말풍선 전체**로
  // 보이므로 따로 붙이지 않는다 — 붙이면 같은 말을 두 번 하는 셈이고 말풍선만 넓어진다)
  const tailMark = markNote && markFav;
  const reviewWidth = reviewText ? Math.ceil(measureLabel(reviewText, MARKER_REVIEW_SIZE, 700)) + 6 : 0;
  const width = textX + textWidth + (tailMark ? 17 : 0) + reviewWidth + 11;
  const height = bodyHeight + tailHeight;
  // **말풍선도 화면과 같은 딥 네이비다**(2026-11-24 사용자 요청).
  // 아파트는 파랑(#1d4ed8/#2563eb) + 원형 배지 + 2동 실루엣,
  // 오피스텔은 보라(#6d28d9/#7c3aed) + 둥근 사각 배지 + 고층 타워,
  // 빌라(연립·다세대)는 에메랄드(#047857/#059669) + 둥근 사각 배지 + 박공지붕 주택,
  // 단독·다가구는 앰버(#b45309/#d97706) + 둥근 사각 배지 + 굴뚝 단독주택으로 구분한다.
  const body = selected
    ? isOffi
      ? "#6d28d9"
      : isRh
        ? "#047857"
        : isSh
          ? "#b45309"
          : "#1d4ed8"
    : colors.markerBody;
  const textColor = selected ? "#ffffff" : colors.markerText;
  const topColor = selected
    ? "rgba(255,255,255,0.88)"
    : rent
      ? "#5eead4"
      : isOffi
        ? "#c4b5fd"
        : isRh
          ? "#6ee7b7"
          : isSh
            ? "#fcd34d"
            : colors.markerTop;

  const border = selected
    ? isOffi
      ? "#c4b5fd"
      : isRh
        ? "#6ee7b7"
        : isSh
          ? "#fcd34d"
          : "#93b4f0"
    : markFav
      ? "#fbbf24"
      : markNote
        ? "#93c5fd"
        : rent
          ? "#2dd4bf"
          : isOffi
            ? "#8b5cf6"
            : isRh
              ? "#10b981"
              : isSh
                ? "#f59e0b"
                : colors.markerBorder;
  // 내 단지는 테두리를 두껍게 — 색만 바꾸면 1px 선이라 멀리서 티가 나지 않는다
  const strokeWidth = !selected && (markFav || markNote) ? 2 : 1;
  const badge = selected
    ? "#ffffff"
    : markFav
      ? "#fbbf24"
      : markNote
        ? "#93c5fd"
        : rent
          ? "#2dd4bf"
          : isOffi
            ? "#7c3aed"
            : isRh
              ? "#059669"
              : isSh
                ? "#d97706"
                : "#2563eb";
  // 아이콘(건물·별·메모지)은 배지 색 위에 올라가므로 **배지와 반대 밝기**여야 보인다
  const glyph = selected
    ? isOffi
      ? "#6d28d9"
      : isRh
        ? "#047857"
        : isSh
          ? "#b45309"
          : "#1d4ed8"
    : rent
      ? "#0b1f1c"
      : markFav || markNote
        ? "#1b2f52"
        : "#ffffff";
  const cx = width / 2;
  const cy = bodyHeight / 2;
  // 두 줄이면 위(평형)·아래(금액)로 나눠 적고, 한 줄이면 가운데에 적는다
  const topBaseline = cy - 2;
  const mainBaseline = twoLines ? cy + 12 : cy + 4.6;
  // 배지 안의 그림은 **`cy` 가 정해진 뒤에** 만든다 — 위로 올리면 선언 전 접근이라 터진다
  const badgeGlyph = markFav
    ? starGlyph(badgeCx, cy, glyph)
    : markNote
      ? noteGlyph(badgeCx, cy, glyph, badge)
      : isOffi
        ? officetelGlyph(badgeCx, cy, glyph, badge)
        : isRh
          ? villaGlyph(badgeCx, cy, glyph, badge)
          : isSh
            ? houseGlyph(badgeCx, cy, glyph, badge)
            : buildingGlyph(badgeCx, cy, glyph, badge);
  const badgeShape = isOffi
    ? `<rect x="${badgeCx - badgeRadius}" y="${cy - badgeRadius}" width="${badgeRadius * 2}"` +
      ` height="${badgeRadius * 2}" rx="5" fill="${badge}"/>`
    : isRh || isSh
      ? `<rect x="${badgeCx - badgeRadius}" y="${cy - badgeRadius}" width="${badgeRadius * 2}"` +
        ` height="${badgeRadius * 2}" rx="6" fill="${badge}"/>`
      : `<circle cx="${badgeCx}" cy="${cy}" r="${badgeRadius}" fill="${badge}"/>`;

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    // 꼬리를 먼저 그리고 몸통을 덮는다 — 몸통이 꼬리의 윗선을 가려 하나로 이어 보인다
    `<polygon points="${cx - 6},${bodyHeight - 3} ${cx + 6},${bodyHeight - 3} ${cx},${height - 0.5}"` +
    ` fill="${body}" stroke="${border}" stroke-width="${strokeWidth}"/>` +
    `<rect x="${strokeWidth / 2}" y="${strokeWidth / 2}" width="${width - strokeWidth}"` +
    ` height="${bodyHeight - strokeWidth}" rx="${twoLines ? (isOffi ? 9 : isRh || isSh ? 10 : 12) : (bodyHeight - strokeWidth) / 2}"` +
    ` fill="${body}" stroke="${border}" stroke-width="${strokeWidth}"/>` +
    badgeShape +
    badgeGlyph +
    (twoLines
      ? `<text x="${textX}" y="${topBaseline}" font-family="${MARKER_FONT_FAMILY}"` +
        ` font-size="${MARKER_TOP_SIZE}" font-weight="600" fill="${topColor}">${escapeXml(label.top)}</text>`
      : "") +
    `<text x="${textX}" y="${mainBaseline}" font-family="${MARKER_FONT_FAMILY}" font-size="${MARKER_MAIN_SIZE}"` +
    ` font-weight="700" fill="${textColor}">${escapeXml(label.main)}</text>` +
    (tailMark ? noteGlyph(textX + textWidth + 10, cy, "#93c5fd", body) : "") +
    // 가 본 단지 — 글자 뒤에 ★점수. 노란색이라 어두운 말풍선 위에서 바로 읽힌다
    (reviewText
      ? `<text x="${textX + textWidth + (tailMark ? 17 : 0) + 5}" y="${mainBaseline}"` +
        ` font-family="${MARKER_FONT_FAMILY}" font-size="${MARKER_REVIEW_SIZE}" font-weight="700"` +
        ` fill="#fbbf24">${escapeXml(reviewText)}</text>`
      : "") +
    // 알림 점 — 말풍선 **밖으로 살짝 걸치게** 둔다(안에 두면 글자와 겹쳐 읽힌다).
    // 흰 테두리를 둘러 어떤 색 말풍선 위에서도 떨어져 보인다.
    (markHit
      ? `<circle cx="${width - 6}" cy="6" r="4.5" fill="#ef4444" stroke="#ffffff" stroke-width="1.5"/>`
      : "") +
    `</svg>`;

  const icon = new Icon({
    src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    anchor: [0.5, 1], // 꼬리 끝이 단지 좌표를 가리킨다
    anchorXUnits: "fraction",
    anchorYUnits: "fraction",
    /*
      **내 단지는 겹쳐도 지우지 않는다**(2026-12-02 사용자 지적: "새로고침하면 은마·삼성동
      힐스테이트·반포자이만 나온다"). 핀 레이어는 `declutter` 로 겹치는 말풍선을 지우는데,
      빽빽한 동네에서는 **표시해 둔 단지가 그 규칙에 걸려 사라졌다** — 서버는 여섯 개를
      모두 내려주는데 화면에 셋만 남았다(실측).

      `declutterMode: "none"` 이면 그 말풍선은 지우기 대상에서 빠진다. 내가 적어 둔 것은
      몇 개뿐이라 조금 겹치더라도 **보이는 쪽이 맞다** — 안 보이면 적어 둔 뜻이 없다.
      (주변시설 아이콘에 쓴 것과 같은 방법이다.)
    */
    declutterMode: selected || isSh || markFav || markNote || markHit || reviewText ? "none" : undefined,
  });
  markerCache.set(key, icon);
  return icon;
}

/*
  주변시설 점의 모양. **종류마다 색이 다르고 그 색은 레이어 단추의 점과 같다**
  (`FacilityLayers.FACILITY_KINDS` 한 곳에서 가져온다) — 두 곳에 적어 두면 범례와 지도가 어긋난다.

  글자를 적지 않는다. 한 화면에 수백 개가 뜨는데 이름까지 붙이면 단지 가격이 읽히지 않는다.
  이름은 마우스를 올렸을 때(툴팁) 보여 준다.
*/
const FACILITY_ICONS = {};
FACILITY_KINDS.forEach((item) => {
  FACILITY_ICONS[item.id] = item.img;
});

const FACILITY_LABELS = {};
FACILITY_KINDS.forEach((item) => {
  FACILITY_LABELS[item.id] = item.label;
});

function facilityLabel(kind) {
  return FACILITY_LABELS[kind] || "시설";
}

const facilityIconCache = {};

/*
  **아이콘 아래에 이름을 적는다**(2026-11-27 사용자 요청) — 지도 서비스와 같은 모양이다.

  **레이어가 보이는 동안에는 늘 적는다.** 처음에는 16 이상에서만 적었는데, 조금만 줄여도
  이름이 사라져 "무엇인지 알 수 없는 점" 이 됐다(사용자 지적). 어차피 레이어 자체가 14.5
  이상에서만 나오고, 겹치는 글자는 `declutter` 가 정리하므로 배율로 또 막을 이유가 없다.
*/

function facilityStyle(feature) {
  const kind = feature.get("kind");
  if (!facilityIconCache[kind]) {
    facilityIconCache[kind] = new Icon({
      src: FACILITY_ICONS[kind],
      // 지도 서비스와 같이 **아이콘 아래 끝이 그 자리**를 가리킨다
      anchor: [0.5, 1],
      scale: 0.75,
      // 겹쳐도 아이콘은 늘 그린다 — 정리 대상은 글자뿐이다
      declutterMode: "none",
    });
  }
  const name = feature.get("name") || "";
  return new Style({
    image: facilityIconCache[kind],
    text: name
      ? new Text({
          text: name.length > 12 ? name.slice(0, 11) + "…" : name,
          font: "600 11px Pretendard, system-ui, sans-serif",
          offsetY: 6,
          textBaseline: "top",
          fill: new Fill({ color: "#1b2f52" }),
          // 흰 테두리를 둘러 어떤 배경지도 위에서도 글자가 읽힌다
          stroke: new Stroke({ color: "rgba(255,255,255,0.92)", width: 3 }),
        })
      : undefined,
  });
}

/**
 * 핀 하나의 모양. <b>조건에 맞지 않으면 `null` 을 돌려 아예 그리지 않는다</b> — 핀을 지웠다
 * 다시 받으면 지도가 멈칫거리고, 안 그린 핀은 클릭 판정에도 걸리지 않아 이 방법이 안전하다.
 */
function pinStyle(feature, selectedAptSeq, filter, thisYear, marks, propertyType) {
  const isSelected = feature.get("apt_seq") === selectedAptSeq;
  // 고른 단지는 조건과 무관하게 남긴다 — 보고 있던 단지가 조건을 켜는 순간 사라지면
  // 왼쪽 상세 패널만 남아 "어디 것인지" 알 수 없다.
  if (!isSelected && !pinMatchesFilter(feature.getProperties(), filter, thisYear, marks)) return null;
  const aptSeq = feature.get("apt_seq");
  const seq = String(aptSeq || "");
  const kind =
    /-S/.test(seq) || propertyType === "sh"
      ? "sh"
      : /-O/.test(seq) || propertyType === "offi"
        ? "offi"
        : /-R/.test(seq) || propertyType === "rh"
          ? "rh"
          : "apt";
  const mark = marks
    ? {
        fav: Boolean(marks.favorites[aptSeq]),
        note: Boolean(marks.notes[aptSeq]),
        // 목표가를 정했고 **그 뒤에 닿은 거래가 있는** 단지만 알림 점을 받는다
        hit: Number(
          marks.targets && marks.targets[aptSeq] ? marks.targets[aptSeq].target_hit_count : 0
        ) > 0,
        /*
          **가 본 단지**(2026-12-02 사용자 요청). 종전에는 그 단지를 직접 열어야만 내 점수가
          보였다 — 열 단지를 고르려고 기록을 남기는 것인데 순서가 거꾸로였다.
          평균이 없으면(사진만 올린 경우) 0 으로 두고 별만 띄운다.
        */
        review:
          marks.reviews && marks.reviews[aptSeq]
            ? Number(marks.reviews[aptSeq].score_avg) || 0
            : null,
      }
    : null;
  return new Style({
    image: markerIcon(pinLabel(feature), isSelected, mark, kind),
    // 고른 단지는 다른 말풍선에 밀려 사라지지 않게 위로 올린다.
    // **내 단지(관심·메모)도 한 단 올린다**(2026-11-25) — 빽빽한 동네에서 다른 말풍선에
    // 덮여 버리면 아무리 눈에 띄게 그려도 보이지 않는다.
    zIndex:
      isSelected
        ? 20
        : mark && mark.hit
          ? 15
          : mark && (mark.fav || mark.note || mark.review !== null && mark.review !== undefined)
            ? 10
            : kind === "sh"
              ? 8
              : 1,
  });
}

/*
  주변시설 정보 창. **점 바로 위에 뜬다**(아이콘이 점 아래 끝을 가리키므로 그만큼 더 올린다).
  좌우로는 지도 밖으로 나가지 않게 양끝에서 민다.
*/
/*
  시설 정보 창의 자리(2026-11-27 고침). **아이콘 바로 옆에 붙인다** — 처음에는 위로 160px 올렸는데
  어느 아이콘을 누른 것인지 알 수 없을 만큼 떨어져 보였다(사용자 지적).

  아이콘은 **아래 끝**이 그 자리를 가리키므로(24px 높이), 세로는 아이콘 위쪽에 맞추고 가로는
  오른쪽에 둔다. 다만 **화면 오른쪽 끝이나 아래쪽**에서는 그대로 두면 잘리므로 그때만 반대편으로
  넘긴다. 폭·높이는 재지 않고 상수로 가늠한다 — 그리기 전에 치수를 알 수 없기 때문이다.
*/
const FACILITY_CARD_W = 248;
/*
  CCTV 창은 **기본을 400px 로 키우고 끌어서 더 키울 수 있게** 했다(2026-12-01 사용자 요청:
  "크게 해 주던지 조절할 수 있게 해 주던지"). 둘 다 한 이유 —
  처음부터 큰 편이 낫지만(320px 에서는 차로가 구분되지 않는다) 지도를 가리는 정도는
  사람마다 다르다. 기본을 키우면 대부분 손댈 일이 없고, 더 보고 싶은 사람만 끌면 된다.
  높이는 영상 비율(3:2)이 정하므로 **가로만** 조절한다.
*/
const FACILITY_CARD_VIDEO_W = 400;
const FACILITY_CARD_MIN_W = 300;
const FACILITY_CARD_MAX_W = 900;
// 맞춰 둔 크기를 다음에 누를 때도 쓴다(새로 고치면 기본값)
let lastStreamWidth = FACILITY_CARD_VIDEO_W;

/*
  정보 창이 붙는 자리(아이콘 기준). **지도 칸 기준**으로 잰다(`box`) — 카드가 지도 칸 안에
  놓이고 `pick.left/top` 도 지도 칸 기준이기 때문이다. 창(window) 크기로 재면 헤더 높이만큼
  어긋나 아래쪽에서 "위로 올리기" 판단이 늦어진다. 칸을 아직 모르면 창 크기로 어림한다.

  **자리는 늘 "기본 크기" 로 잡는다**(`baseW`·`tall`). 지금 늘어난 크기로 잡으면 모서리를
  끄는 동안 자리가 같이 움직여 **창이 위아래로 튀고 왼쪽으로 밀린다**(2026-12-01 실제 발생:
  오른쪽으로 끌었는데 오른쪽 끝은 그대로고 왼쪽 끝이 밀려났다). 크기를 키우면 왼쪽 위
  모서리는 그대로 두고 **오른쪽·아래로 자라는** 쪽이 예상에 맞는다.

  `pinned` = 사용자가 한 번이라도 끌어 옮긴 창. 그때부터는 **넘기기(flip)를 하지 않는다** —
  화면 끝에 가까워질 때마다 반대쪽으로 튀어, 일부러 놓아 둔 자리가 무너진다(실제 발생:
  지도를 조금 끌었더니 창이 가로로 333px 날아갔다).
*/
const facilityAnchor = (pick, box, pinned) => {
  const vw = (box && box.w) || (typeof window === "undefined" ? 1200 : window.innerWidth);
  const vh = (box && box.h) || (typeof window === "undefined" ? 800 : window.innerHeight);
  if (pinned) return { left: pick.left + 12, top: pick.top - 28 };
  const baseW = pick.stream ? FACILITY_CARD_VIDEO_W : FACILITY_CARD_W;
  const tall = pick.stream ? Math.round((FACILITY_CARD_VIDEO_W * 2) / 3) + 100 : 180;
  // 오른쪽에 자리가 없으면 아이콘 왼쪽으로 넘긴다
  const toLeft = pick.left + 14 + baseW > vw - 16;
  // 아래쪽에 가까우면 아이콘 위로 올린다(대략적인 높이로 가늠한다)
  const toUp = pick.top + tall > vh - 16;
  return {
    left: toLeft ? Math.max(8, pick.left - baseW - 12) : pick.left + 12,
    top: toUp ? Math.max(8, pick.top - tall - 20) : Math.max(8, pick.top - 28),
  };
};

const facilityCardStyle = (pick, shift, streamWidth, box) => {
  const vw = (box && box.w) || (typeof window === "undefined" ? 1200 : window.innerWidth);
  const vh = (box && box.h) || (typeof window === "undefined" ? 800 : window.innerHeight);
  const width = pick.stream ? streamWidth : FACILITY_CARD_W;
  const anchor = facilityAnchor(pick, box, shift.pinned);
  /*
    끌어 옮긴 뒤에도 **화면 밖으로 완전히 내보내지는 않는다** — 손잡이(머리말)가 남아
    있어야 다시 끌어올 수 있다.
  */
  const clampedLeft = Math.min(Math.max(anchor.left + shift.x, 80 - width), vw - 80);
  const clampedTop = Math.min(Math.max(anchor.top + shift.y, 8), vh - 48);
  return {
    position: "absolute",
    left: clampedLeft,
    top: clampedTop,
    zIndex: 12,
    width: width + "px",
    boxSizing: "border-box",
    padding: "0.55rem 0.6rem 0.6rem",
    borderRadius: "10px",
    background: colors.surfaceSolid,
    border: `1px solid ${colors.lineStrong}`,
    boxShadow: colors.shadow,
  };
};

const facilityCardHeadStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.45rem",
  // 끌 수 있다는 것이 커서로 보이게. 끄는 동안 글자가 선택되면 파랗게 번진다.
  cursor: "grab",
  userSelect: "none",
  touchAction: "none",
};

/*
  크기 조절 손잡이. 카드 오른쪽 아래 **모서리에 겹쳐** 둔다 — 자리를 따로 차지하면
  작은 카드에서 한 줄이 더 늘어난다. 빗금 두 줄로 "여기를 끌 수 있다" 만 알린다.
*/
const facilityResizeStyle = {
  position: "absolute",
  right: "2px",
  bottom: "2px",
  width: "16px",
  height: "16px",
  cursor: "nwse-resize",
  touchAction: "none",
  borderRight: `2px solid ${colors.lineStrong}`,
  borderBottom: `2px solid ${colors.lineStrong}`,
  borderBottomRightRadius: "8px",
  opacity: 0.8,
};

const facilityInfoListStyle = {
  margin: "0.5rem 0 0",
  paddingTop: "0.45rem",
  borderTop: `1px solid ${colors.line}`,
  display: "flex",
  flexDirection: "column",
  gap: "0.22rem",
};

const facilityInfoRowStyle = { display: "flex", gap: "0.4rem", alignItems: "baseline" };

const facilityInfoKeyStyle = {
  margin: 0,
  width: "4.4rem",
  flexShrink: 0,
  fontSize: "0.7rem",
  color: colors.textFaint,
};

const facilityInfoValStyle = {
  margin: 0,
  flex: 1,
  minWidth: 0,
  fontSize: "0.74rem",
  lineHeight: 1.45,
  color: colors.textSoft,
  wordBreak: "break-all",
  // 운영시간은 요일마다 줄이 바뀐다 — 서버가 넣은 줄바꿈을 살린다
  whiteSpace: "pre-line",
};

const facilityCardIconStyle = { width: "22px", height: "22px", objectFit: "contain", flexShrink: 0 };

const facilityCardTitleStyle = {
  flex: 1,
  minWidth: 0,
  fontSize: "0.8rem",
  fontWeight: 700,
  color: colors.text,
};

const facilityCardCloseStyle = {
  border: "none",
  background: "transparent",
  color: colors.textFaint,
  fontSize: "0.75rem",
  fontFamily: "inherit",
  cursor: "pointer",
  padding: "0 0.1rem",
  flexShrink: 0,
};


const hoverOn = (event) => {
  event.currentTarget.style.background = colors.raisedHover;
};
const hoverOff = (event) => {
  event.currentTarget.style.background = "transparent";
};

const pickMenuStyle = {
  position: "absolute",
  zIndex: 6,
  width: "236px",
  boxSizing: "border-box",
  padding: "0.35rem",
  borderRadius: "12px",
  border: `1px solid ${colors.lineStrong}`,
  background: colors.surfaceSolid,
  boxShadow: colors.shadow,
  display: "flex",
  flexDirection: "column",
  gap: "0.15rem",
};
const pickMenuHeadStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "0.1rem",
  padding: "0.4rem 0.5rem 0.45rem",
  borderBottom: `1px solid ${colors.line}`,
  marginBottom: "0.15rem",
  minWidth: 0,
};
const pickMenuNameStyle = { fontSize: "0.82rem", fontWeight: 700, color: colors.text, overflowWrap: "anywhere" };
const pickMenuAddrStyle = { fontSize: "0.7rem", color: colors.textFaint, overflowWrap: "anywhere", lineHeight: 1.4 };
const pickMenuItemStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.6rem",
  width: "100%",
  padding: "0.45rem 0.5rem",
  border: "none",
  borderRadius: "8px",
  background: "transparent",
  color: colors.text,
  fontSize: "0.82rem",
  fontWeight: 600,
  fontFamily: "inherit",
  textAlign: "left",
  cursor: "pointer",
};
const pickMenuTextStyle = { display: "flex", flexDirection: "column", gap: "0.05rem", lineHeight: 1.25 };
const pickMenuSubStyle = { fontSize: "0.68rem", fontWeight: 400, color: colors.textFaint };
const pickMenuPinStyle = { marginRight: "0.3rem", color: colors.accent, fontWeight: 400 };

const wrapStyle = {
  position: "relative",
  width: "100%",
  height: "100%",
  // 타일이 아직 안 온 자리. 밝은 회색이면 로딩 중에 화면이 번쩍인다.
  background: colors.backdrop,
  overflow: "hidden",
};

const mapStyle = { width: "100%", height: "100%" };

/*
  **헤더가 접히고 펴지는 동안의 그림판**(2026-12-02).

  헤더 높이가 바뀌면 지도 칸도 함께 바뀌고 OpenLayers 가 매 프레임 지도를 다시 그려
  접기가 28fps 까지 떨어졌다. 그동안만 그림판을 **화면 높이로 못 박아** 크기가 바뀌지
  않게 한다 — 넘치는 부분은 바깥(`wrapStyle` 의 `overflow: hidden`)이 자른다.

  **위를 기준으로 붙여 둔다**(`top: 0`). 그러면 헤더가 올라갈 때 지도도 **같은 만큼 함께**
  올라가 한 덩어리로 움직인다.
*/
const frozenMapStyle = {
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  height: "100vh",
};

const badgeBaseStyle = { ...pill, position: "absolute" };

/*
  단계 알림은 **위 가운데에서 잠깐 떴다 사라진다**(2026-11-25 사용자 요청).

  2026-11-24 에는 오른쪽 위에 **늘 붙어 있었다**(그 전에는 왼쪽 위였는데 패널에 가려 옮겼다).
  단계는 줌을 바꾼 **그 순간에만** 궁금한 정보라 계속 띄울 값이 아니고, 그 자리는 배경지도
  고르기가 쓴다. 위 가운데는 검색창(왼쪽)·배경지도(오른쪽) 사이라 비어 있다.
*/
const LEVEL_TOAST_MS = 1800;

const levelToastBaseStyle = {
  ...pill,
  position: "absolute",
  top: "0.75rem",
  left: "50%",
  background: "rgba(27, 49, 89, 0.96)",
  color: colors.text,
  fontWeight: 600,
  whiteSpace: "nowrap",
  // 지도를 끌 때 걸리지 않게 — 읽기만 하는 표시다
  pointerEvents: "none",
  zIndex: 5,
  transition: "opacity 0.26s ease, transform 0.26s cubic-bezier(0.4, 0, 0.2, 1)",
};

const levelToastShownStyle = {
  ...levelToastBaseStyle,
  opacity: 1,
  transform: "translate(-50%, 0)",
};

const levelToastHiddenStyle = {
  ...levelToastShownStyle,
  opacity: 0,
  transform: "translate(-50%, -0.45rem)",
};

/*
  배경지도 고르기 — 종전에 단계 배지가 쓰던 **오른쪽 위**다.

  **미리보기를 그림 파일이 아니라 진짜 타일로** 쓴다(`BASE_MAPS`). 아이콘을 그려 넣으면 실제
  지도와 달라지고, 이 저장소는 이미지 파일을 들이지 않는 구성이다.
*/
// 오른쪽 위에 세로로 쌓는 칸. 배경지도와 조건이 **오른쪽 끝을 맞춰** 선다.
const rightStackStyle = {
  position: "absolute",
  top: "0.75rem",
  right: "0.75rem",
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: "0.4rem",
  zIndex: 4,
};

/*
  **폰: 검색창 줄 바로 아래에서 시작한다**(2026-12-03). 검색창과 배경지도가 같은 높이에 있어
  겹쳤다(실측 x 207~308).

  처음에는 `top: 6rem` 으로 고정했는데, 화면이 조금만 넓으면 검색창과 "내 단지" 가 **한 줄에
  들어가** 줄 높이가 절반이 되고 그만큼 **빈 자리가 생겼다**(사용자 지적: "지도 설정이 너무
  아래로 떨어져 있다"). 그래서 `App` 이 **검색창 줄의 실제 높이를 재서** 넘겨준다.

  검색을 위에 두는 쪽을 골랐다. 지도에서 먼저 하는 일은 "찾기" 이고, 배경지도·조건은 찾은
  뒤에 만지는 것이다.
*/
const rightStackPhoneStyle = (overlayTop) => ({
  ...rightStackStyle,
  // 0.75rem(검색창 줄의 윗여백) + 줄 높이 + 0.4rem(사이 간격)
  top: "calc(0.75rem + " + Math.round(overlayTop || 0) + "px + 0.4rem)",
});
// 조건은 펼친 목록이 지도 위로 떠야 해서 자리만 잡아 준다(목록 위치는 PinFilter 가 정한다)
// 조건과 주변시설을 **세로로** 쌓는다(가로로 두면 좁은 화면에서 지도를 가린다)
const filterSlotStyle = {
  position: "relative",
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: "0.4rem",
};

const baseSwitchStyle = {
  display: "flex",
  gap: "0.3rem",
  padding: "0.3rem",
  borderRadius: "12px",
  background: colors.surface,
  border: `1px solid ${colors.line}`,
  boxShadow: colors.shadowSoft,
};

const baseItemStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "0.18rem",
  width: "50px",
  padding: "0.18rem",
  borderRadius: "9px",
  border: "1px solid transparent",
  background: "transparent",
  cursor: "pointer",
  fontFamily: "inherit",
};

const baseItemOnStyle = {
  ...baseItemStyle,
  border: `1px solid ${colors.accent}`,
  background: colors.accentSoft,
};

const baseThumbStyle = {
  width: "42px",
  height: "42px",
  borderRadius: "7px",
  objectFit: "cover",
  display: "block",
  // 타일을 못 받아도 칸이 무너지지 않게 바탕을 깔아 둔다
  background: colors.raised,
};

// 지형 미리보기 — 일반 지도 위에 음영을 곱해 겹친다(지도와 같은 모양)
const baseThumbStackStyle = { position: "relative", display: "block", width: "42px", height: "42px" };
const baseThumbShadeStyle = {
  ...baseThumbStyle,
  position: "absolute",
  inset: 0,
  background: "transparent",
  mixBlendMode: "multiply",
};

const baseLabelStyle = { fontSize: "0.68rem", color: colors.textFaint, lineHeight: 1.2 };

const baseLabelOnStyle = { ...baseLabelStyle, color: colors.text, fontWeight: 600 };

const errorBadgeStyle = {
  ...badgeBaseStyle,
  top: "0.75rem",
  left: "50%",
  transform: "translateX(-50%)",
  color: colors.danger,
  border: `1px solid ${colors.dangerLine}`,
};

// 핀 준비 안내는 오른쪽 위에 있는 것 **아래 줄**이다. 2026-11-24 에는 단계 배지(약 2.2rem)
// 아래였고, 2026-11-25 에 그 자리를 배경지도 고르기가 넘겨받으며 더 내려왔다
// (0.75rem + 미리보기 42 + 글자 ~13 + 여백 ~10 = 약 5.3rem). **위 칸의 높이를 바꾸면 같이 고칠 것.**
const pinNoticeStyle = {
  position: "absolute",
  top: "5.6rem",
  right: "0.75rem",
  maxWidth: "240px",
  padding: "0.55rem 0.8rem",
  borderRadius: "10px",
  background: colors.surface,
  border: `1px solid ${colors.warnLine}`,
  fontSize: "0.78rem",
  color: colors.warn,
  lineHeight: 1.5,
  boxShadow: colors.shadowSoft,
};

const pinNoticeSubStyle = {
  display: "block",
  marginTop: "0.3rem",
  color: colors.textFaint,
  fontSize: "0.72rem",
};

/**
 * 토스트 — 지도 아래 가운데에서 올라온다(2026-11-11).
 *
 * <p>자리를 <b>아래 가운데</b>로 둔 이유: 오른쪽 위에는 단계 배지·핀 준비 안내가 있고,
 * 오른쪽 아래는 확대·축소 단추(2026-11-24 옮김)와 핀 설명이 쓴다. 왼쪽은 패널이 덮는다.
 *
 * <p><b>`pointerEvents` 는 상자에만 둔다</b> — 지도 위에 떠 있으므로 상자 밖에서는 지도를
 * 끌 수 있어야 한다. 그래서 그릇을 따로 두지 않고 상자 하나만 띄운다.
 */
/*
  "단지 불러오는 중" — 토스트와 같은 **아래 가운데**지만 누를 것이 없는 표시라 지도를 끄는 데
  걸리지 않게 한다(`pointerEvents: none`). 토스트가 뜨면 이 표시는 숨는다(위 렌더 참고).
*/
const pinLoadingStyle = {
  position: "absolute",
  bottom: "1.1rem",
  left: "50%",
  transform: "translateX(-50%)",
  display: "flex",
  alignItems: "center",
  gap: "0.45rem",
  padding: "0.42rem 0.85rem",
  borderRadius: "999px",
  background: "rgba(27, 49, 89, 0.94)",
  border: `1px solid ${colors.line}`,
  color: colors.text,
  fontSize: "0.8rem",
  fontWeight: 600,
  whiteSpace: "nowrap",
  boxShadow: colors.shadowSoft,
  pointerEvents: "none",
  zIndex: 5,
};

const toastBaseStyle = {
  position: "absolute",
  bottom: "1.1rem",
  left: "50%",
  display: "flex",
  alignItems: "center",
  gap: "0.6rem",
  // 폭을 글 길이에 맞춘다(2026-12-17). left: 50% 로 놓인 상자는 폭이 화면의 절반 안으로 줄어
  // 폰에서 글이 한 글자씩 세로로 쌓였다(390px 실측). 최대 폭은 그대로 둔다.
  width: "max-content",
  maxWidth: "min(30rem, calc(100% - 2rem))",
  boxSizing: "border-box",
  padding: "0.6rem 0.65rem 0.6rem 0.85rem",
  borderRadius: "12px",
  // 토스트도 카드와 같은 톤이다 — 혼자 더 어두우면 지도 위에서 다른 물건처럼 보인다
  background: "rgba(27, 49, 89, 0.96)",
  border: `1px solid ${colors.line}`,
  color: colors.textSoft,
  fontSize: "0.82rem",
  lineHeight: 1.45,
  boxShadow: colors.shadow,
  transition: "opacity 0.26s ease, transform 0.26s cubic-bezier(0.4, 0, 0.2, 1)",
  zIndex: 5,
};

/**
 * 움직임을 줄여 달라고 설정한 사용자에게는 전환을 걸지 않는다.
 *
 * <p>인라인 스타일에는 미디어 쿼리를 쓸 수 없어 `matchMedia` 로 직접 본다. 서버에서 그릴 때를
 * 대비해 `window` 유무를 확인한다(이 프로젝트는 브라우저에서만 그리지만 습관을 맞춘다).
 */
const reduceMotion =
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// 보일 때 · 숨을 때 — `transform` 에 가운데 맞춤(-50%)이 함께 들어가므로 두 상태를 따로 적는다
const toastShownStyle = {
  ...toastBaseStyle,
  transition: reduceMotion ? "none" : toastBaseStyle.transition,
  opacity: 1,
  transform: "translate(-50%, 0)",
};

const toastHiddenStyle = {
  ...toastShownStyle,
  opacity: reduceMotion ? 1 : 0,
  transform: reduceMotion ? "translate(-50%, 0)" : "translate(-50%, 0.6rem)",
};

const toastIconStyle = { fontSize: "1.05rem", lineHeight: 1, flexShrink: 0 };

const toastTextStyle = { minWidth: 0 };

const toastTitleStyle = { display: "block", color: "#ffffff", fontWeight: 600, marginBottom: "0.1rem" };

const toastActionStyle = {
  flexShrink: 0,
  padding: "0.35rem 0.7rem",
  borderRadius: "8px",
  border: `1px solid ${colors.accentSolid}`,
  background: colors.accentSolid,
  color: "#ffffff",
  fontSize: "0.78rem",
  fontWeight: 600,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const toastCloseStyle = {
  flexShrink: 0,
  width: "1.6rem",
  height: "1.6rem",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: "8px",
  border: "none",
  background: "transparent",
  color: colors.textFaint,
  fontSize: "0.8rem",
  cursor: "pointer",
};

// 핀·지역 설명은 오른쪽 아래지만 **확대·축소 단추 위로** 올려 둔다(2026-11-24) — 단추가
// 왼쪽 위에서 이 자리로 내려왔다. 겹치면 설명이 단추를 덮어 지도를 확대할 수 없다.
// 계산: 단추 아래 여백 3.3em + 단추 묶음 높이 약 4.1em = 위쪽 끝 약 7.4em → 그보다 위에 둔다.
// **단추의 `bottom` 을 고치면 이 값도 함께 고칠 것.**
const tooltipStyle = {
  position: "absolute",
  bottom: "8rem",
  right: "0.75rem",
  display: "flex",
  flexDirection: "column",
  gap: "0.15rem",
  padding: "0.5rem 0.8rem",
  borderRadius: "10px",
  background: colors.surface,
  border: `1px solid ${colors.line}`,
  fontSize: "0.85rem",
  color: colors.text,
  maxWidth: "260px",
  boxShadow: colors.shadowSoft,
};

const tooltipSubStyle = { fontSize: "0.76rem", color: colors.textFaint };

// 말풍선 테두리와 같은 노랑 — 지도에서 본 그 색이 설명에도 있어야 "그 표시" 로 이어진다
const tooltipFavStyle = {
  marginTop: "0.3rem",
  alignSelf: "flex-start",
  padding: "0.12rem 0.4rem",
  borderRadius: "999px",
  background: colors.warnSoft,
  border: `1px solid ${colors.warnLine}`,
  color: colors.warn,
  fontSize: "0.7rem",
  fontWeight: 600,
};

/**
 * 핀 옆 메모 쪽지. 자리는 `peekFor` 가 계산한다.
 *
 * <p>색은 <b>메모 표시와 같은 하늘색</b>이다 — 지도에서 본 그 테두리 색이 쪽지에도 있어야
 * "그 표시의 내용" 으로 이어 읽힌다.
 */
const notePeekStyle = (peek) => ({
  position: "absolute",
  left: `${peek.left}px`,
  top: `${peek.top}px`,
  // 위에 둘 때는 아래 끝을 기준으로 위로 자란다 — 쪽지 높이를 몰라도 핀을 덮지 않는다
  transform: peek.below ? undefined : "translateY(-100%)",
  width: `${NOTE_PEEK_WIDTH}px`,
  maxHeight: `${NOTE_PEEK_MAX_HEIGHT}px`,
  boxSizing: "border-box",
  zIndex: 6,
  display: "flex",
  flexDirection: "column",
  gap: "0.25rem",
  padding: "0.5rem 0.65rem",
  borderRadius: "10px",
  background: colors.surfaceSolid,
  border: `1px solid #93c5fd`,
  boxShadow: colors.shadow,
  pointerEvents: "none",
});

const notePeekHeadStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.25rem",
  fontSize: "0.78rem",
  fontWeight: 700,
  color: colors.text,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const notePeekStarStyle = { color: colors.warn, fontSize: "0.8rem" };
const notePeekReviewStyle = {
  display: "block",
  fontSize: "0.72rem",
  lineHeight: 1.45,
  color: colors.textFaint,
  marginBottom: "0.15rem",
};
const notePeekScoreStyle = { color: colors.warn };

/*
  메모 본문. **줄바꿈을 살리고 길면 줄인다** — 1,000자까지 적을 수 있어 그대로 두면 쪽지가
  지도를 덮는다. 여섯 줄까지만 보이고 나머지는 단지를 열어 본다.
*/
const notePeekBodyStyle = {
  fontSize: "0.76rem",
  lineHeight: 1.5,
  color: colors.textSoft,
  whiteSpace: "pre-wrap",
  display: "-webkit-box",
  WebkitLineClamp: 6,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
};
