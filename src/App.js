import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  PROPERTY_TYPES,
  fetchComplexes,
  fetchMeta,
  fetchEmdList,
  fetchRanking,
  fetchRegions,
  fetchRentMonthly,
  fetchFavoriteKeys,
  fetchFavoriteTargets,
  linkKakao,
  fetchFavorites,
  fetchPlans,
  fetchMapFacilities,
  fetchMemberStatus,
  fetchRouteStatus,
  fetchNotes,
  fetchReviews,
  isLoggedIn,
  fetchStatus,
  fetchTradeMonthly,
  fetchTrades,
  findPropertyType,
} from "./api";
import Header from "./components/Header";
import ComingSoon from "./components/ComingSoon";
import EstateMap from "./components/EstateMap";
import MapSidePanel, { mapOverlayLeft } from "./components/MapSidePanel";
import useIsPhone, { readIsPhoneOnce } from "./useIsPhone";
import ComplexDetail from "./components/ComplexDetail";
import ComplexSearch from "./components/ComplexSearch";
import PinFilter, { EMPTY_PIN_FILTER } from "./components/PinFilter";
import FacilityLayers from "./components/FacilityLayers";
import MyEstate from "./components/MyEstate";
import RouteCard from "./components/RouteCard";
import { buildRoute, distanceM } from "./visitRoute";
import DirectionsPicker from "./components/DirectionsPicker";
import DirectionsCard from "./components/DirectionsCard";
import useRoadRoute from "./useRoadRoute";
import useTransitRoute from "./transitRoute";
import MyPage from "./components/MyPage";
import MinePopover from "./components/MinePopover";
import { todayYmd } from "./components/DateCalendar";
import { colors } from "./theme";
import { publishShareReady } from "./shareReady";
import LoadingBar from "./components/LoadingBar";
import About from "./components/About";
import Contact from "./components/Contact";

// 허브는 로컬에서 3000번 포트에 따로 뜬다. 운영은 같은 오리진의 최상위 경로다.
// (sj-lab-openapi-web·지도와 같은 규칙 — 절대 경로를 하드코딩하면 로컬에서 404 가 난다)
function resolveHubUrl() {
  const hostname = window.location.hostname;
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return "http://localhost:3000";
  }
  return "/";
}

/** meta 의 기간 범위로 선택 가능한 yyyyMM 목록을 만든다(최근이 위로). */
function buildMonthOptions(fromYm, toYm) {
  if (!fromYm || !toYm) return [];
  const months = [];
  let year = Math.floor(fromYm / 100);
  let month = fromYm % 100;
  while (year * 100 + month <= toYm) {
    months.push(year * 100 + month);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months.reverse();
}

/*
  **기본 기간(최근 12개월)을 `/meta` 를 기다리지 않고 먼저 정한다**(2026-12-18 사용자 지적:
  "처음 들어가면 핀이 뜨는 데 3~4초가 걸린다").

  지도는 기간이 있어야 핀을 부른다. 종전에는 `/meta` 가 와서 기간이 정해진 **뒤에야** 핀 요청이
  나가 첫 화면이 왕복 하나를 더 기다렸다(실측: 서버를 막 띄운 직후 0.5초 + 그 뒤 렌더 0.3초).
  지금은 **마지막으로 본 자료의 끝 달**(이 브라우저에 기억해 둔 값)로, 처음이면 **이번 달**로
  기간을 먼저 정해 핀을 바로 부르고, `/meta` 가 다른 값을 주면 그때 바꾼다(그 경우만 한 번 더 받는다).
  같은 규칙(끝 달에서 11개월 앞, 자료 시작 달보다 앞으로 가지 않는다)을 `/meta` 를 받은 뒤에도 쓴다.
*/
const DATA_TO_MEMO_KEY = "sjLabEstateDataToYm";

function readRememberedDataTo() {
  try {
    const value = window.localStorage.getItem(DATA_TO_MEMO_KEY);
    return /^\d{6}$/.test(value || "") ? Number(value) : null;
  } catch (error) {
    return null;
  }
}

function rememberDataTo(toYm) {
  try {
    if (/^\d{6}$/.test(String(toYm))) window.localStorage.setItem(DATA_TO_MEMO_KEY, String(toYm));
  } catch (error) {
    // 저장이 막혀 있으면(사생활 보호 모드 등) 다음에도 이번 달로 짐작한다
  }
}

function thisMonthYm() {
  const now = new Date();
  return now.getFullYear() * 100 + now.getMonth() + 1;
}

function defaultPeriodFor(toYm, fromLimit) {
  let year = Math.floor(toYm / 100);
  let month = (toYm % 100) - 11;
  while (month < 1) {
    month += 12;
    year -= 1;
  }
  let from = year * 100 + month;
  if (fromLimit && from < fromLimit) from = fromLimit;
  return { from: String(from), to: String(toYm) };
}

// 화면 전환 — 지도 사이트의 "지도 / 소개 / 저장소 · 문의" 와 같은 구성.
// 라우터를 쓰지 않는 저장소 규칙이라(openapi-web 과 같음) 상태 하나로 바꿔 그린다.
/**
 * 헤더의 화면 전환 목록.
 *
 * <p><b>`kind` 가 탭이 어느 칸에 설지 정한다</b>(2026-11-25 사용자 요청). `feature` 는 실제로
 * 쓰는 기능(지도 · 마이페이지), `info` 는 이 사이트를 설명하는 포트폴리오 영역
 * (소개 · 저장소 · 문의)이고, 헤더가 둘을 <b>세로선으로 가른 별개의 묶음</b>으로 그린다 —
 * 계정 영역까지 합쳐 `기능 │ 설명 │ 계정` 이다. 탭을 더할 때는 `kind` 만 적어 주면 된다.
 *
 * <p>같은 날 먼저 시도한 방법은 되돌렸다 — 설명 쪽을 오른쪽 작은 글자 링크로 바꿨더니 지도와
 * 마이페이지 <b>사이에</b> 끼었고 생김새까지 달라져 더 헷갈렸다. 그래서 지금은 <b>단추 모양을
 * 그대로 두고 칸만</b> 나눈다. 지도와 마이페이지는 <b>어떤 경우에도 붙여 둘 것.</b>
 *
 * <p><b>첫 탭의 이름은 "지도" 다</b>(2026-12-09 사용자 요청). 이 화면의 본문이 지도이고
 * 마이페이지에서 돌아갈 곳도 지도라, "실거래" 라는 이름은 <b>사이트 이름과 겹쳐</b>
 * 어디로 가는 단추인지 알려 주지 못했다. <b>`id` 는 `data` 로 그대로 둔다</b> — 화면 전환
 * 상태·조건 초기화 등 여러 곳이 이 값을 보고 갈린다(이름만 바뀐 것이다).
 */
const PAGES = [
  { id: "data", label: "지도", kind: "feature" },
  // 가 본 단지·관심 단지·메모·내 정보를 한 화면에 펼쳐 보는 곳(2026-11-25 추가). 지도 안의
  // "내 단지"(왼쪽 패널 탭 · 지도 위 팝업)와는 다르다 — 그쪽은 단지 목록이고 이쪽은 계정 화면이다.
  //
  // **이름은 "내 임장 노트" 다**(2026-12-15 사용자 요청, 종전 "마이페이지"). 이 사이트가 하는
  // 일이 임장 기록인데 "마이페이지" 는 어느 사이트에나 있는 말이라 **무엇이 들어 있는지 알려
  // 주지 못했다.** `id` 는 `mine` 으로 그대로 둔다 — 화면 전환·카카오 연결 복귀 등 여러 곳이
  // 이 값으로 갈린다(바뀐 것은 이름뿐. 첫 탭을 "지도" 로 바꿀 때와 같은 규칙).
  { id: "mine", label: "내 임장 노트", kind: "feature" },
  { id: "about", label: "소개", kind: "info" },
  { id: "contact", label: "저장소 · 문의", kind: "info" },
];

// 개발 변경 로그(발행 페이지) — 지도·허브와 같은 주소를 쓴다
const LOG_URL = "https://claude.ai/artifact/HhEYu2UmxSko5h8uef7hB9";

/**
 * 첫 화면의 기본 지역 — 서울 강남구.
 *
 * **전국을 기본값으로 두면 첫 화면이 몇 초 멈춘다.** 평균·중위를 내려면 인덱스에 없는 금액·면적을
 * 실제로 읽어야 해서 전국은 매매 8.6초·전월세 28.7초였다(실측). 지역 한 곳은 0.04초다.
 * 그래서 작은 범위로 먼저 그리고, 전국은 사용자가 고를 때만 조회한다.
 * (전국 집계를 미리 계산해 두는 스크립트가 적용되면 이 기본값을 바꿔도 된다 —
 *  sj-lab/db/estate/estate_apt_monthly_matview.sql)
 */
const DEFAULT_SIDO_CD = "11";
const DEFAULT_SGG_CD = "11680";

/**
 * 왼쪽 패널의 보기 전환.
 *
 * 지도가 화면 전체를 쓰므로(호갱노노와 같은 구성) 목록·추세·순위는 모두 패널 안에 들어간다.
 * 처음에는 단지 목록을 보여 준다 — 지도에서 핀이나 지역을 누르면 그 자리에 단지 시세가 열린다.
 */
const PANEL_TABS = [
  ["complex", "단지"],
  ["trade", "매매"],
  ["rent", "전월세"],
  ["ranking", "순위"],
  // 회원 기능(2026-11-24). 표가 없거나 로그인하지 않았어도 **탭은 남긴다** — 안에서
  // "로그인하면 쓸 수 있습니다" 를 설명한다. 탭을 숨기면 기능이 있는지조차 알 수 없다.
  ["mine", "내 단지"],
];

/**
 * 길찾기 두 끝으로 동선을 만든다(2026-12-16). 한쪽만 있어도 만든다 — 그 점만 지도에 이름표로
 * 그리고 카드가 나머지 줄을 비워 둔다. 둘 다 없으면 null(카드를 닫는다).
 */
function buildDirections(origin, dest) {
  if (!origin && !dest) return null;
  const pointOf = (place) => ({ lon: Number(place.lon), lat: Number(place.lat) });
  const stops = [];
  if (origin) {
    stops.push({
      plan_id: "origin",
      role: "origin",
      order: 1,
      badge: "출발",
      point: pointOf(origin),
      apt_seq: origin.apt_seq,
      apt_nm: origin.name,
      umd_nm: origin.current ? "" : origin.address,
      legM: null,
    });
  }
  let totalM = 0;
  if (dest) {
    const point = pointOf(dest);
    totalM = origin ? distanceM(stops[0].point, point) : 0;
    stops.push({
      plan_id: "dest",
      role: "dest",
      order: stops.length + 1,
      badge: "도착",
      point,
      apt_seq: dest.apt_seq,
      apt_nm: dest.name,
      umd_nm: dest.current ? "" : dest.address,
      legM: origin ? totalM : null,
    });
  }
  return { kind: "direct", origin: origin || null, dest: dest || null, stops, missing: [], totalM, at: Date.now() };
}

function App() {
  /*
    **폰에서는 패널이 지도를 덮는 창이다**(2026-12-02). 겹치는 것들을 패널 폭만큼 밀면
    화면 밖으로 나가 문서가 가로로 넓어졌다(실측 794px) — 폰에서는 밀지 않는다.
  */
  const isPhone = useIsPhone();

  /*
    **헤더를 접고 펴는 동안 지도 칸의 크기를 묶어 둔다**(2026-12-02).

    헤더 높이가 바뀌면 지도 칸도 함께 바뀌고 OpenLayers 가 **매 프레임 지도를 다시
    그린다** — 접기가 28fps(최악 89ms)로 떨어져 "덜그럭" 거리던 원인이다(지도가 없는
    소개 화면은 같은 코드로 53fps). 그동안 **지도 그림판만** 화면 높이로 잡아 두면 지도는
    **시작과 끝에 한 번씩만** 크기를 맞춘다(실측 13프레임 → 31프레임).

    묶는 자리는 `EstateMap` 안의 **지도 그림판 하나**다(`frozen`). 바깥 껍데기를 늘리면
    왼쪽 패널까지 같이 늘어나 그 아래가 잘린다.
  */
  const [headerAnimating, setHeaderAnimating] = useState(false);

  /*
    **지도 위 오른쪽 도구 묶음은 검색창 줄 바로 아래에 선다**(2026-12-03).

    처음에는 폰에서 `top: 6rem` 으로 고정했는데, 화면이 조금만 넓어도 검색창과 "내 단지" 가
    **한 줄에 들어가** 줄 높이가 절반이 되고 그만큼 **빈 자리가 생겼다**(사용자 지적:
    "지도 설정이 너무 아래로 떨어져 있다").

    그래서 숫자로 적지 않고 **검색창 줄의 실제 높이를 재서** 넘긴다. 줄이 한 줄이면 바로
    아래, 두 줄이면 그만큼 아래가 된다.
  */
  const searchRowRef = useRef(null);
  const [searchRowHeight, setSearchRowHeight] = useState(0);

  useLayoutEffect(() => {
    const el = searchRowRef.current;
    if (!el) {
      return undefined;
    }
    const measure = () => setSearchRowHeight(el.getBoundingClientRect().height);
    measure();
    if (typeof ResizeObserver !== "function") {
      return undefined;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  });
  // 매물 종류(아파트·오피스텔·빌라·다가구) — 헤더 네비가 고른다
  const [propertyType, setPropertyType] = useState("apt");
  // 빌라·다가구 탭 안에서 세부 필터(전체=villa / 빌라·연립=rh / 단독·다가구=sh)
  const [villaScope, setVillaScope] = useState("villa");
  const activeQueryType = propertyType === "villa" ? villaScope : propertyType;
  // 서버가 알려 주는 종류별 서비스 여부. 받기 전에는 api.js 의 기본값을 쓴다
  const [serverTypes, setServerTypes] = useState(null);

  const [status, setStatus] = useState(null);
  const [meta, setMeta] = useState(null);
  const [regions, setRegions] = useState([]);
  const [loadError, setLoadError] = useState("");
  /** 범위·지역 목록을 이미 받은(또는 받는 중인) 매물 종류 — 같은 종류를 두 번 부르지 않게 한다. */
  const metaLoadedForRef = useRef("");

  // 첫 조회(상태·범위·지역 목록)가 끝날 때까지도 로딩바를 보여 준다
  const [initialLoading, setInitialLoading] = useState(true);

  const [page, setPage] = useState("data");

  /*
    지도가 아닌 화면에서는 **스크롤 막대 자리를 늘 잡아 둔다**(2026-12-17). 내 임장 노트는 받는 동안
    뼈대(화면보다 짧다)를 그렸다가 목록(화면보다 길다)으로 바뀌는데, 그때 막대가 새로 생기며 문서 폭이
    줄어 **헤더 메뉴가 옆으로 밀렸다**(흔들림 값 0.1). 지도는 화면을 꽉 채워야 해서 건드리지 않는다.
  */
  useEffect(() => {
    const root = document.documentElement;
    root.style.overflowY = page === "data" ? "" : "scroll";
    return () => {
      root.style.overflowY = "";
    };
  }, [page]);
  // 왼쪽 패널에서 무엇을 보고 있는지. 지도는 화면 전체이므로 탭이 아니다.
  const [tab, setTab] = useState("complex");
  // 지역은 시도 → 시군구 → 읍면동 3단계로 고른다. 읍면동은 이름(umdNm)으로 가린다.
  const [sidoCd, setSidoCd] = useState(DEFAULT_SIDO_CD);
  const [sggCd, setSggCd] = useState("");
  const [umdNm, setUmdNm] = useState("");
  const [emdList, setEmdList] = useState([]);
  // 단지 탭 — 목록과 고른 단지
  const [complexes, setComplexes] = useState([]);
  const [complexKeyword, setComplexKeyword] = useState("");
  const [selectedComplex, setSelectedComplex] = useState(null);
  // 고른 단지가 차지하는 넓이(㎡). 지도가 테두리를 받을 때 함께 알려 주고 상세 패널이 적는다.
  const [complexAreaM2, setComplexAreaM2] = useState(null);
  // 지도가 알려 주는 "지금 보고 있는 단계"(sido / sgg / emd) — 줌에 따라 바뀐다
  const [mapLevel, setMapLevel] = useState("emd");
  // 패널에서 지역을 고르면 지도를 그곳으로 옮기라고 부탁한다(지도가 처리한 뒤 비워진다)
  const [focusRequest, setFocusRequest] = useState(null);
  /**
   * 목록에서 고른 단지로 지도를 옮기라는 요청(2026-10-29).
   *
   * <p>핀을 눌러 고른 경우에는 **지도를 움직이지 않는다** — 이미 보고 있는 자리라서 움직이면
   * 눈이 따라가야 한다. 목록은 지도 밖에서 고르는 것이라 그 자리로 데려다줘야 한다.
   * 같은 단지를 다시 눌러도 동작하도록 시각(`at`)을 함께 담는다.
   */
  const [complexFocus, setComplexFocus] = useState(null);
  /*
    같은 날 임장 동선(2026-12-16). `{ date, stops, missing, totalM, orderBy, at }` 이고
    지도(번호 핀 · 점선)와 아래 카드가 함께 읽는다. 닫으면 `null`.
  */
  const [visitRoute, setVisitRoute] = useState(null);
  /*
    동선의 실제 길(2026-12-16). 서버에 길찾기 키가 있을 때만 걷기 · 차를 고를 수 있고,
    없으면 지금처럼 직선만 보인다. 고른 방법은 다른 날 동선을 열어도 그대로 둔다.
  */
  const [roadReady, setRoadReady] = useState(false);
  // 첫 이동 방법은 대중교통(2026-12-17 사용자 요청: "대중교통, 차, 걷기순"). 동선 카드에는
  // 대중교통이 없어 걷기로 본다(roadMode).
  const [routeMode, setRouteMode] = useState("transit");
  /*
    대중교통(2026-12-17)은 **길찾기(출발 → 도착)에만** 있다. 임장 동선(여러 단지)에서 대중교통을
    고른 채 동선을 열면 걷기로 본다. 대중교통 버튼은 키가 없어도 늘 보인다 — 그때는 카카오맵 ·
    네이버지도로 넘기는 버튼만 쓴다(`transitReady` 는 우리 지도에 그릴 수 있는지다).
  */
  const [transitReady, setTransitReady] = useState(false);
  // 자전거(2026-12-17) — OpenStreetMap 자전거 길이라 TMAP 키가 없어도 쓸 수 있다(`bike_ready`)
  const [bikeReady, setBikeReady] = useState(false);
  const isDirect = Boolean(visitRoute && visitRoute.kind === "direct");
  const transitActive = Boolean(isDirect && routeMode === "transit" && visitRoute.origin && visitRoute.dest);
  const roadMode =
    routeMode === "bike"
      ? bikeReady
        ? "bike"
        : "line"
      : !roadReady
      ? "line"
      : routeMode === "transit"
      ? isDirect
        ? "line"
        : "walk"
      : routeMode;
  const roadRoute = useRoadRoute(visitRoute, roadMode);
  const transitRoute = useTransitRoute(visitRoute, transitActive && transitReady);
  // 대중교통 경로 여러 개 중 고른 것 — 길찾기를 새로 열면(`at`) 첫 번째로 돌아간다
  const [transitPick, setTransitPick] = useState({ at: null, index: 0 });
  const transitIndex = visitRoute && transitPick.at === visitRoute.at ? transitPick.index : 0;
  /*
    지도에 넘길 길. **새 길을 받는 동안 직선으로 돌아가지 않게** 한다(2026-12-16 사용자 지적:
    "걷기, 차로 바꿀 때 직선이 잠깐 나왔다가 사라진다"). 같은 동선에서 받아 둔 길이 있으면 새
    길이 올 때까지 그것을 두고, 아직 하나도 없으면 선 없이 번호 핀만 그린다(`pending`).
    직선은 직선을 고르거나 길찾기가 실패했을 때만 그린다.
  */
  const lastRoadRef = useRef(null);
  if (roadRoute.status === "ok" && visitRoute) {
    lastRoadRef.current = { at: visitRoute.at, data: roadRoute.data };
  }
  let mapRoad = null;
  if (roadRoute.status === "ok") {
    mapRoad = roadRoute.data;
  } else if (roadRoute.status === "loading") {
    const last = lastRoadRef.current;
    mapRoad = last && visitRoute && last.at === visitRoute.at ? last.data : { pending: true, legs: [] };
  }
  /*
    대중교통을 고르면 지도에 그 경로(걷는 구간 + 버스 · 지하철 구간)를 그린다. 같은 경로면 같은
    물건을 넘긴다(useMemo) — 매번 새로 만들면 지도가 그릴 때마다 선을 지우고 다시 그린다.
    못 받았으면(키 없음 · 결과 없음 · 한도) 직선으로 둔다.
  */
  const transitPaths =
    transitRoute.status === "ok" && transitRoute.data && transitRoute.data.ok ? transitRoute.data.paths || [] : [];
  const transitPath = transitPaths[transitIndex] || transitPaths[0] || null;
  const transitMapRoad = useMemo(
    () => (transitPath ? { transit: transitPath, legs: [] } : null),
    [transitPath]
  );
  if (transitActive) {
    if (transitMapRoad) mapRoad = transitMapRoad;
    else if (transitReady && transitRoute.status === "loading") mapRoad = { pending: true, legs: [] };
    else mapRoad = null;
  }
  // 단지 핀 준비 상태(좌표 수집 진행률). 지도가 알려 준다.
  const [pinInfo, setPinInfo] = useState(null);
  // 지도 핀 거르개(평형·가격·연식)와 "몇 개 중 몇 개" 표시용 숫자.
  // 거르기는 화면에서 하므로 서버 조건으로 넘어가지 않는다(`PinFilter.js` 설명 참고).
  const [pinFilter, setPinFilter] = useState(EMPTY_PIN_FILTER);
  const [pinCount, setPinCount] = useState({ total: 0, shown: 0 });

  /*
    지도에 켜 둔 **주변시설 레이어**(2026-11-27 사용자 요청). 처음에는 다 꺼 둔다 —
    아파트를 보러 온 화면이라 시설 점이 먼저 깔리면 단지 말풍선이 묻힌다.
    켠 것이 없으면 조회가 DB 까지 가지 않으므로 평소에는 비용이 없다.
  */
  const [facilityKinds, setFacilityKinds] = useState([]);
  // null 이면 '너무 멀어서 안 그림', {} 면 '켠 종류 없음'(EstateMap 이 구분해 알려 준다)
  const [facilityCounts, setFacilityCounts] = useState({});
  // 지도 데이터를 읽을 권한이 있는지(없으면 레이어 단추 자체를 숨긴다)
  const [facilityReady, setFacilityReady] = useState(false);

  // 회원 기능(관심 단지·메모)을 쓸 수 있는 상태인지. 표가 아직 없으면 false 로 오고,
  // 그때는 단지 상세의 관심 단추를 그리지 않는다(눌러도 안 되는 단추를 두지 않는다).
  const [memberReady, setMemberReady] = useState(false);
  /*
    회원 상태를 **받았는지**(2026-12-17). `memberReady` 의 첫 값 false 는 "아직 모른다" 와 "쓸 수 없다"
    를 가르지 못해, 내 임장 노트가 열리자마자 "아직 쓸 수 없습니다" 를 잠깐 띄웠다가 바꿨다.
  */
  const [memberStatusKnown, setMemberStatusKnown] = useState(false);
  /*
    목표가 알림을 쓸 수 있는지 — 관심 단지 표에 컬럼을 더해야 켜진다(2026-11-25).
    `memberReady` 와 **따로** 둔다: 표는 있는데 컬럼만 아직 없는 상태가 정상이고, 그때
    관심 담기·메모는 그대로 쓰면서 목표가 단추만 숨긴다.
  */
  const [targetReady, setTargetReady] = useState(false);
  /*
    임장 체크리스트를 쓸 수 있는지 — 표가 하나 더 필요하다(2026-12-01).
    역시 **따로** 둔다: 표가 없어도 관심 담기·메모·목표가는 그대로 쓴다.
  */
  const [reviewReady, setReviewReady] = useState(false);
  // 사진·동영상은 표가 또 하나다 — 점수만 쓰는 상태도 정상이라 따로 둔다
  const [reviewFileReady, setReviewFileReady] = useState(false);
  // 주차 점수·사진 설명은 나중에 더한 칸이라 또 따로 둔다(2026-12-02)
  const [reviewExtraReady, setReviewExtraReady] = useState(false);
  /*
    호가·중개사 칸이 있는지(2026-12-16). 없으면 임장 기록 창의 호가 영역과
    비교 창의 호가 줄만 숨고 나머지는 그대로 쓴다.
  */
  const [reviewAskingReady, setReviewAskingReady] = useState(false);
  /*
    임장 계획을 쓸 수 있는지 — 표가 또 하나다(2026-12-15).
    없으면 계획 탭과 "임장 계획하기" 만 숨기고 나머지는 그대로 쓴다.
  */
  const [planReady, setPlanReady] = useState(false);
  /*
    카카오 동의 화면에서 **방금 돌아왔는지**. 돌아오면 주소에 `?code=...` 가 붙어 있고,
    그 값을 서버에 한 번 넘기면 연결이 끝난다(토큰은 서버가 받아 보관한다 — 화면은 만지지 않는다).
  */
  const [kakaoNotice, setKakaoNotice] = useState(null);
  // 관심·메모가 바뀌면 이 값을 올려 "내 단지" 목록을 다시 읽게 한다.
  const [memberReload, setMemberReload] = useState(0);
  // 지도 말풍선에 붙일 내 표시 — { favorites: {aptSeq: true}, notes: {aptSeq: 메모} }
  const [memberMarks, setMemberMarks] = useState(null);
  /*
    지도 위 "내 단지" 팝업에 뿌릴 관심 단지 목록(이름·지역·새 거래·좌표).

    **팝업을 열 때 받아 온다** — 표시용 `memberMarks` 와 달리 이쪽은 단지마다 거래를 세는
    무거운 질의라(`left join lateral` 두 개) 화면을 열 때마다 부를 값이 아니다.
    담기·메모가 바뀌면(`memberReload`) 다음에 열 때 다시 받는다.
  */
  const [mineRows, setMineRows] = useState([]);
  // 같은 팝업의 "다가오는 임장"(2026-12-17) — 오늘부터 갈 예정인 계획. 열 때 관심 목록과 함께 받는다
  const [minePlans, setMinePlans] = useState([]);
  const [mineLoading, setMineLoading] = useState(false);
  const mineLoadedRef = useRef(0);
  /*
    **폰에서는 접은 채로 연다**(2026-12-02). 패널이 화면을 꽉 채우므로 열어 두면 지도가
    아예 보이지 않는다 — 지도를 보러 온 화면에서 지도가 안 보이면 길을 잃는다.
    손잡이를 누르면 펼쳐진다. 큰 화면은 종전대로 펼친 채로 연다(둘이 나란히 선다).
  */
  const [panelOpen, setPanelOpen] = useState(() => !readIsPhoneOnce());
  // 짐작한 기본 기간 — `/meta` 가 오면 맞춰 고친다(위 `defaultPeriodFor` 주석)
  const [initialPeriod] = useState(() => defaultPeriodFor(readRememberedDataTo() || thisMonthYm()));
  const [fromYm, setFromYm] = useState(initialPeriod.from);
  const [toYm, setToYm] = useState(initialPeriod.to);
  // 지금 기간이 짐작한 값인지. `/meta` 를 한 번 반영하면 false 가 된다
  const periodGuessRef = useRef({ provisional: true, ...initialPeriod });
  const [aptNm, setAptNm] = useState("");

  const [tradeMonthly, setTradeMonthly] = useState([]);
  const [rentMonthly, setRentMonthly] = useState([]);
  const [trades, setTrades] = useState([]);
  const [ranking, setRanking] = useState([]);
  const [loading, setLoading] = useState(false);

  const username = window.SjLabAuth ? window.SjLabAuth.getUsername() : "";

  // 서버가 돌려주는 목록이 있으면 그걸 쓴다 — "준비 중"을 화면에만 적어 두면
  // 서버에서 열었을 때 화면을 또 고쳐야 한다.
  const propertyTypes = useMemo(() => {
    if (!serverTypes) return PROPERTY_TYPES;
    return PROPERTY_TYPES.map((type) => {
      const fromServer = serverTypes.find((item) => item.id === type.id);
      return fromServer ? { ...type, available: fromServer.available } : type;
    });
  }, [serverTypes]);

  const currentType = useMemo(
    () => propertyTypes.find((type) => type.id === propertyType) || findPropertyType(propertyType),
    [propertyTypes, propertyType]
  );

  // 처음 한 번 — 사용 가능 상태와 종류 목록
  useEffect(() => {
    fetchStatus()
      .then((data) => {
        setStatus(data);
        if (data && data.propertyTypes) setServerTypes(data.propertyTypes);
        // 쓸 수 없는 상태면 뒤에 더 받을 것이 없으므로 여기서 로딩바를 끝낸다
        if (!data || !data.ready) setInitialLoading(false);
      })
      .catch((error) => {
        // 조회 서버가 아직 배포되지 않았으면 게이트웨이가 503(또는 404)을 준다.
        // 그때 빨간 오류만 띄우면 "고장난 사이트"로 보이므로, 서버가 ready:false 로 답한 것과
        // 같은 안내 배너를 쓴다(화면 구성은 그대로 보이고 데이터만 비어 있다).
        if (error.status === 503 || error.status === 404) {
          setStatus({
            ready: false,
            message: "부동산 조회 서버가 아직 준비되지 않았습니다.",
            detail: "서버가 응답하지 않습니다(배포 중이거나 아직 배포 전). 잠시 뒤 다시 열어 보세요.",
          });
        } else {
          setLoadError(error.message);
        }
        setInitialLoading(false);
      });
  }, []);

  /**
   * 회원 기능을 쓸 수 있는지 한 번 묻는다(표가 없으면 `ready:false`).
   *
   * 실패하면 그냥 꺼 둔다 — 회원 기능이 안 되는 것은 지도·시세를 보는 데 아무 영향이 없고,
   * 여기서 오류를 띄우면 "부동산 데이터에 문제가 있다" 로 읽힌다.
   */
  /*
    주변시설을 쓸 수 있는 상태인지 한 번 묻는다. 권한(GRANT)은 DB 담당자가 주므로 **아직 없는
    것이 정상**이고, 그때는 레이어 단추를 그리지 않는다(눌러도 안 되는 단추를 두지 않는다).
    아주 작은 영역으로 물어 본다 — 준비 여부만 알면 되므로 데이터를 받을 필요가 없다.
  */
  useEffect(() => {
    fetchMapFacilities(activeQueryType, "14135000,4510000,14135100,4510100", ["convenience_store"])
      .then((data) => setFacilityReady(Boolean(data && data.ready)))
      .catch(() => setFacilityReady(false));
  }, [activeQueryType]);

  useEffect(() => {
    fetchRouteStatus()
      .then((info) => {
        setRoadReady(Boolean(info && info.ready));
        setTransitReady(Boolean(info && info.transit_ready));
        setBikeReady(Boolean(info && info.bike_ready));
      })
      .catch(() => setRoadReady(false));
  }, []);

  useEffect(() => {
    fetchMemberStatus()
      .then((info) => {
        setMemberReady(Boolean(info && info.ready));
        setTargetReady(Boolean(info && info.target_ready));
        setReviewReady(Boolean(info && info.review_ready));
        setReviewFileReady(Boolean(info && info.review_file_ready));
        setReviewExtraReady(Boolean(info && info.review_extra_ready));
        setReviewAskingReady(Boolean(info && info.review_asking_ready));
        setPlanReady(Boolean(info && info.plan_ready));
        // 보고서 공유(2026-12-30) — 버튼이 서너 겹 아래에 있어 props 대신 `shareReady.js` 로 알린다
        publishShareReady(Boolean(info && info.share_ready));
        setMemberStatusKnown(true);
      })
      .catch(() => {
        publishShareReady(false);
        setMemberStatusKnown(true);
        setMemberReady(false);
        setTargetReady(false);
        setReviewReady(false);
        setReviewFileReady(false);
        setReviewExtraReady(false);
        setReviewAskingReady(false);
        setPlanReady(false);
      });
  }, []);

  /**
   * 카카오 동의 화면에서 돌아왔을 때 — 주소의 `code` 로 연결을 마친다(2026-11-26).
   *
   * <p><b>주소에서 바로 지운다.</b> `code` 는 한 번만 쓸 수 있는 값이라, 남겨 두면 새로고침할
   * 때마다 "이미 쓴 값" 으로 실패한다. 즐겨찾기에 담기거나 공유되는 것도 막는다.
   *
   * <p>연결이 끝나면 **마이페이지로 보낸다** — 연결 단추가 거기 있으므로 결과도 거기서 봐야
   * 이어진다. 처음 한 번만 돈다.
   */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    if (!code) return;
    params.delete("code");
    params.delete("state");
    const rest = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (rest ? "?" + rest : ""));
    if (!isLoggedIn()) return;
    setPage("mine");
    linkKakao(code)
      .then(() => {
        setKakaoNotice({ ok: true, text: "카카오톡이 연결되었습니다. 시험 삼아 한 통 보내 보세요." });
        setMemberReload((prev) => prev + 1);
      })
      .catch((error) => {
        /*
          **실패를 반드시 보여 준다.** 종전에는 위쪽 빨간 띠(`loadError`)에 넣었는데 그 띠는
          지도 화면에서만 그려져, 마이페이지로 돌아온 사용자에게는 **아무 일도 없었던 것처럼**
          보였다 — 연결 단추를 다시 누르면 같은 동의 화면만 또 떴다(2026-11-26 실제 발생).
          카카오 카드 안에 적어 "무엇이 잘못됐는지" 가 그 자리에서 보이게 한다.
        */
        setKakaoNotice({ ok: false, text: error.message || "카카오 연결에 실패했습니다." });
      });
  }, []);

  /*
    **지도 말풍선에 내 표시를 달기 위한 목록**(2026-11-25 사용자 요청).

    단지 키만 있으면 되므로 가벼운 쪽(`/favorites/keys`)을 쓰고, 메모는 본문까지 받아 둔다 —
    둘 다 한 사람 것이라 많아야 수십 건이다. **담기·메모 저장 때마다 다시 받는다**
    (`memberReload`) — 그래야 담은 단지의 말풍선에 별이 바로 뜬다.
    로그인하지 않았으면 비워 둔다(핀에 표시할 것이 없다).
  */
  useEffect(() => {
    if (!memberReady || !isLoggedIn()) {
      setMemberMarks(null);
      return undefined;
    }
    let alive = true;
    /*
      목표가도 함께 받는다(2026-11-25). **정해 둔 단지만** 돌려주는 목록이라, 하나도 안
      정했으면 서버에서 행이 0개라 무거운 집계가 아예 돌지 않는다 — 그래서 표시용으로
      화면을 열 때마다 불러도 된다. 컬럼이 없는 DB 에서는 빈 목록이 온다.
    */
    /*
      임장 기록도 함께 받는다(2026-12-02 사용자 요청: "지도에 가 본 단지가 보였으면").
      목록 한 번이면 되고(한 사람의 기록은 많아야 수백 개), 표가 없으면 아예 묻지 않는다.
    */
    Promise.all([
      fetchFavoriteKeys(),
      fetchNotes(),
      targetReady ? fetchFavoriteTargets() : null,
      reviewReady ? fetchReviews().catch(() => null) : null,
    ])
      .then(([keys, notes, targets, reviews]) => {
        if (!alive) return;
        const favorites = {};
        ((keys && keys.items) || []).forEach((key) => {
          favorites[key] = true;
        });
        const noteMap = {};
        /*
          **이름·지역도 함께 들고 있는다**(2026-11-26). 메모만 남긴 단지는 관심 목록에 없어,
          글만 들고 있으면 지도 위 "내 단지" 팝업에 **`11650-3500` 같은 단지 키가 그대로**
          찍혔다(사용자 지적). 이름은 서버가 메모 목록에 이미 실어 보낸다.
        */
        const noteMeta = {};
        ((notes && notes.items) || []).forEach((row) => {
          if (!row || !row.note) return;
          noteMap[row.apt_seq] = row.note;
          noteMeta[row.apt_seq] = {
            apt_nm: row.apt_nm,
            umd_nm: row.umd_nm,
            lon: row.lon,
            lat: row.lat,
            favorite: row.favorite,
          };
        });
        const targetMap = {};
        ((targets && targets.items) || []).forEach((row) => {
          if (row && row.apt_seq) targetMap[row.apt_seq] = row;
        });
        const reviewMap = {};
        (((reviews && reviews.items) || [])).forEach((row) => {
          if (row && row.apt_seq) reviewMap[row.apt_seq] = row;
        });
        setMemberMarks({
          favorites,
          notes: noteMap,
          noteMeta,
          targets: targetMap,
          reviews: reviewMap,
        });
      })
      .catch(() => {
        // 표시가 안 붙을 뿐이다 — 지도는 그대로 돌아야 한다
      });
    return () => {
      alive = false;
    };
  }, [memberReady, targetReady, reviewReady, memberReload]);

  /*
    고른 종류의 데이터 범위와 지역 목록. 종류를 바꾸면 다시 읽는다.

    **`/estate/status` 를 기다리지 않는다**(2026-12-09 사용자 지적: "첫 접속에 핀이 늦게
    뜬다"). 종전에는 status → (meta · regions) → 지도 호출 순으로 **세 번을 줄줄이** 기다려,
    운영에서 핀 요청이 **838ms 에야 시작**됐다(실측: status 366~430 · meta 524~797 ·
    핀 838~2137). 기간(`fromYm`·`toYm`)이 meta 에서 와야 지도가 움직이기 때문이다.

    status 는 "쓸 수 있는 상태인가"를 알려 줄 뿐이고, 기본 종류(`apt`)는 바뀌지 않는다 —
    그래서 **처음부터 나란히** 부른다. status 가 나중에 "준비 안 됨" 으로 오면 화면이 그
    안내를 띄우므로 여기서 받아 둔 값은 쓰이지 않는다(헛도는 호출 2개가 전부다).

    **같은 종류를 두 번 받지 않게** `metaLoadedForRef` 로 막는다 — status 가 도착하면 이
    effect 가 한 번 더 도는데, 그때 또 부르면 호출만 늘고 첫 화면은 그대로다.
  */
  useEffect(() => {
    if (status && (!status.ready || !currentType.available)) {
      if (!status.ready) setInitialLoading(false);
      // 서비스가 준비되지 않았으면 짐작한 기간도 거둔다 — 그대로 두면 지도가 헛된 조회를 계속 보낸다
      if (periodGuessRef.current.provisional) {
        setFromYm("");
        setToYm("");
      }
      metaLoadedForRef.current = "";
      return;
    }
    if (metaLoadedForRef.current === activeQueryType) return;
    metaLoadedForRef.current = activeQueryType;
    setLoadError("");
    setInitialLoading(true);
    Promise.all([fetchMeta(activeQueryType), fetchRegions(activeQueryType)])
      .then(([metaData, regionData]) => {
        const items = regionData.items || [];
        setMeta(metaData);
        setRegions(items);
        // 기본 지역을 먼저 정한다 — 비워 두면 전국이 조회돼 첫 화면이 몇 초 멈춘다
        // (DEFAULT_SGG_CD 주석 참고). 그 지역이 목록에 없으면 첫 지역을 쓴다.
        setSggCd((prev) => {
          if (prev) return prev;
          if (items.some((region) => region.sgg_cd === DEFAULT_SGG_CD)) return DEFAULT_SGG_CD;
          const first = items[0];
          if (first) {
            setSidoCd(first.sido_cd || "");
            return first.sgg_cd;
          }
          return "";
        });
        // 기본 기간은 가장 최근 12개월 — 전 기간을 한 번에 그리면 눈금이 빽빽해진다
        const guess = periodGuessRef.current;
        periodGuessRef.current = { provisional: false };
        if (metaData && metaData.trade_to_ym) {
          const next = defaultPeriodFor(Number(metaData.trade_to_ym), Number(metaData.trade_from_ym) || null);
          rememberDataTo(metaData.trade_to_ym);
          if (guess.provisional) {
            // 짐작이 맞았으면 값이 같아 아무 일도 없다. 그사이 사람이 기간을 바꿨으면 그대로 둔다
            setToYm((prev) => (prev === guess.to ? next.to : prev));
            setFromYm((prev) => (prev === guess.from ? next.from : prev));
          } else {
            setToYm(next.to);
            setFromYm(next.from);
          }
        } else if (guess.provisional) {
          // 자료가 없으면 종전처럼 기간을 비운다(짐작한 기간으로 빈 조회를 하지 않게)
          setToYm("");
          setFromYm("");
        }
      })
      .catch((error) => {
        // 실패하면 다음 차례에 다시 받을 수 있게 표시를 지운다(status 가 오면 한 번 더 돈다)
        metaLoadedForRef.current = "";
        setLoadError(error.message);
      })
      .finally(() => setInitialLoading(false));
  }, [status, activeQueryType, currentType.available]);

  // 시도 목록은 시군구 목록에서 묶어 만든다 — 서버 호출을 늘리지 않기 위해 시군구 응답에
  // 시도 코드·이름이 함께 들어 있다.
  const sidoList = useMemo(() => {
    const map = new Map();
    regions.forEach((region) => {
      const code = region.sido_cd || "";
      if (!code) return;
      const found = map.get(code);
      if (found) {
        found.deal_count += Number(region.deal_count) || 0;
      } else {
        map.set(code, {
          sido_cd: code,
          sido_nm: region.sido_nm || code,
          deal_count: Number(region.deal_count) || 0,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.sido_nm.localeCompare(b.sido_nm, "ko"));
  }, [regions]);

  const sggList = useMemo(
    () => (sidoCd ? regions.filter((region) => region.sido_cd === sidoCd) : []),
    [regions, sidoCd]
  );

  // 시군구를 고르면 그 안의 읍면동을 받아 온다(자연키 인덱스를 타서 빠르다 — 캐시하지 않는다)
  useEffect(() => {
    if (!status || !status.ready || !currentType.available || !sggCd) {
      setEmdList([]);
      return;
    }
    let alive = true;
    fetchEmdList(activeQueryType, sggCd)
      .then((data) => {
        if (alive) setEmdList(data.items || []);
      })
      .catch(() => {
        if (alive) setEmdList([]);
      });
    return () => {
      alive = false;
    };
  }, [status, currentType.available, activeQueryType, sggCd]);

  // 패널에서 지역을 고르면 상태를 바꾸고 **지도도 그곳으로 옮긴다**.
  // 지도를 손으로 밀어도 같은 상태가 바뀌므로(handleMapRegionChange) 두 방향이 같은 값을 본다.
  const handleSelectSido = (nextSido) => {
    setSidoCd(nextSido);
    setUmdNm("");
    setSelectedComplex(null);
    if (!nextSido) {
      setSggCd("");
      return;
    }
    const first = regions.find((region) => region.sido_cd === nextSido);
    setSggCd(first ? first.sgg_cd : "");
    setFocusRequest({ level: "sido", code: nextSido });
  };

  const handleSelectSgg = (nextSgg) => {
    setSggCd(nextSgg);
    setUmdNm("");
    setSelectedComplex(null);
    if (nextSgg) setFocusRequest({ level: "sgg", code: nextSgg });
  };

  const handleSelectUmd = (nextUmd) => {
    setUmdNm(nextUmd);
    setSelectedComplex(null);
    // 읍면동은 코드가 아니라 이름으로 가리므로(두 표의 공통 키가 이름뿐) 이름으로 찾아 달라고 한다
    if (nextUmd) setFocusRequest({ level: "emd", name: nextUmd });
  };

  /**
   * 지도가 알려 주는 "지금 보고 있는 지역". 줌·이동으로 바뀐다.
   *
   * <p>지도를 밀고 당기는 것만으로 조건이 따라오게 하려는 것이다. 같은 값이면 상태를 건드리지
   * 않는다 — 안 그러면 지도 → 상태 → 지도로 되돌아가는 고리가 생긴다.
   */
  const handleMapRegionChange = useCallback((context) => {
    setMapLevel(context.level);
    setSidoCd((prev) => (context.sidoCd && context.sidoCd !== prev ? context.sidoCd : prev));
    setSggCd((prev) => {
      if (context.level === "sido") return prev;
      return context.sggCd && context.sggCd !== prev ? context.sggCd : prev;
    });
  }, []);

  /** 목록에서 단지를 누르면 상세를 열고 **지도도 그 자리로** 옮긴다(핀이 보이는 줌까지 당긴다). */
  const handleSelectComplexFromList = useCallback((complex) => {
    setSelectedComplex(complex);
    const lon = Number(complex && complex.lon);
    const lat = Number(complex && complex.lat);
    if (Number.isFinite(lon) && Number.isFinite(lat) && lon !== 0 && lat !== 0) {
      setComplexFocus({ lon, lat, at: Date.now() });
    }
  }, []);

  /**
   * 헤더 검색창에서 단지를 고르면 — **지역 조건을 그 단지에 맞추고** 상세를 열고 지도를 옮긴다.
   *
   * <p>목록 선택(`handleSelectComplexFromList`)과 다른 점이 두 가지다.
   * <ul>
   *   <li>검색은 **보고 있는 지역 밖**의 단지를 고를 수 있다. 패널 조회가 `sggCd` 를 쓰므로
   *       시도·시군구를 먼저 맞추지 않으면 상세가 비거나 엉뚱한 지역을 본다.</li>
   *   <li>헤더에서 고르므로 **패널을 열고 단지 탭으로 바꿔 줘야** 한다(목록은 이미 패널 안이다).</li>
   * </ul>
   */
  const handleSelectComplexFromSearch = useCallback(
    (complex) => {
      if (!complex) return;
      const seq = String(complex.apt_seq || "");
      const pt = complex.property_type || "";
      if (pt === "offi" || /-O/.test(seq)) {
        setPropertyType((prev) => (prev === "offi" ? prev : "offi"));
      } else if (pt === "villa" || pt === "rh" || pt === "sh" || /-[RS]/.test(seq)) {
        setPropertyType((prev) => (prev === "villa" ? prev : "villa"));
        if (/-S/.test(seq) && villaScope === "rh") setVillaScope("villa");
        if (/-R/.test(seq) && villaScope === "sh") setVillaScope("villa");
      } else if (pt === "apt") {
        setPropertyType((prev) => (prev === "apt" ? prev : "apt"));
      }
      const nextSgg = complex.sgg_cd ? String(complex.sgg_cd) : "";
      if (nextSgg) {
        const found = regions.find((region) => region.sgg_cd === nextSgg);
        if (found && found.sido_cd) setSidoCd(found.sido_cd);
        setSggCd(nextSgg);
        setUmdNm("");
      }
      setSelectedComplex({
        apt_seq: complex.apt_seq,
        umd_nm: complex.umd_nm,
        apt_nm: complex.apt_nm,
        lon: complex.lon,
        lat: complex.lat,
      });
      setTab("complex");
      setPanelOpen(true);
      const lon = Number(complex.lon);
      const lat = Number(complex.lat);
      if (Number.isFinite(lon) && Number.isFinite(lat) && lon !== 0 && lat !== 0) {
        setComplexFocus({ lon, lat, at: Date.now() });
      }
    },
    [regions, villaScope]
  );
  /**
   * <b>내 단지 화면</b>에서 단지를 고르면 지도로 돌아가 그 단지를 연다(2026-11-25).
   *
   * <p>검색에서 고르는 것과 같은 일을 하되 <b>화면 전환이 하나 더</b> 붙는다 — 이 화면에는
   * 지도가 없으므로 먼저 지도 화면으로 돌아가야 단지가 보인다.
   * 좌표(`lon`·`lat`)는 서버가 관심·메모 목록에 함께 실어 보낸다 — 없으면 패널만 열리고
   * 지도는 제자리였다(좌표를 아직 못 받은 단지는 지금도 그렇다).
   */
  const handleSelectComplexFromMyPage = useCallback(
    (complex) => {
      setPage("data");
      handleSelectComplexFromSearch(complex);
    },
    [handleSelectComplexFromSearch]
  );

  /**
   * 일정에서 "동선 보기" 를 누르면(2026-12-16) 그날 계획으로 순서를 정하고 지도로 간다.
   *
   * <p>내 임장 노트 화면에서 누르면 지도 화면으로 넘어간다. **폰에서는 패널을 접는다** —
   * 폰의 패널은 지도를 덮는 창이라 펴 둔 채로는 동선이 보이지 않는다.
   */
  const handleShowRoute = useCallback(
    ({ date, rows }) => {
      setVisitRoute({ date, ...buildRoute(rows), at: Date.now() });
      setPage("data");
      if (isPhone) setPanelOpen(false);
    },
    [isPhone]
  );

  /*
    길찾기(2026-12-16). 두 끝(출발 · 도착)을 정하면 **임장 동선과 같은 길**로 그린다 —
    `visitRoute.kind = "direct"` 인 두 곳짜리 동선이라 걷기 · 차 · 직선 전환, 받아 둔 길 재사용,
    실패할 때 직선으로 돌아가기가 그대로 따라온다. 동선과 길찾기는 한 번에 하나만 보인다.

    끝을 정하는 길은 셋이다. ① 단지 상세의 🧭(도착 = 그 단지) ② 출발 · 도착 고르기 창
    (내 위치 · 장소 찾기 · 최근) ③ 지도 오른쪽 클릭(폰은 길게 누르기, 같은 날 사용자 요청).
    한쪽만 정해졌으면 카드가 나머지 줄을 비워 두고 그 줄을 눌러 고른다.
  */
  const [picker, setPicker] = useState(null); // { role: "origin" | "dest" }
  const directRoute = visitRoute && visitRoute.kind === "direct" ? visitRoute : null;
  /*
    폰에서 길찾기 카드를 **접어 둘지**(2026-12-17 사용자 요청: 폰에서 차 길찾기 카드가 지도를 가림).
    펼친 카드는 화면의 절반 가까이를 덮어 길이 위쪽 버튼들 아래 좁은 띠에 눌려 보였다. 두 끝이
    다 정해지면 접은 채로(시간 · 거리 · 걷기/차 한 줄) 시작하고, 지도도 그만큼만 비켜 맞춘다.
  */
  const [directionsCollapsed, setDirectionsCollapsed] = useState(false);
  const applyEnds = useCallback(
    (origin, dest) => {
      const next = buildDirections(origin, dest);
      // 폰에서 두 끝이 다 정해지면 카드를 접는다 — 한쪽이 비었으면 그 줄을 눌러야 하므로 편다
      setDirectionsCollapsed(Boolean(isPhone && next && next.origin && next.dest));
      setVisitRoute(next);
      setPage("data");
      // 폰에서는 두 끝이 다 정해지면 패널을 접는다 — 펴 둔 채로는 길이 보이지 않는다
      if (next && next.origin && next.dest && isPhone) setPanelOpen(false);
    },
    [isPhone]
  );
  const handlePickEnd = useCallback(
    (role, place) => {
      const origin = role === "origin" ? place : directRoute ? directRoute.origin : null;
      const dest = role === "dest" ? place : directRoute ? directRoute.dest : null;
      applyEnds(origin, dest);
      // 둘 다 정해졌으면 창을 닫고, 아니면 비어 있는 쪽 줄로 넘어간다(창 하나에 두 줄이 있다)
      if (origin && dest) setPicker(null);
      else setPicker({ role: origin ? "dest" : "origin" });
    },
    [directRoute, applyEnds]
  );
  /*
    지도 오른쪽 클릭(폰은 길게 누르기)으로 고를 때는 고르기 창을 띄우지 않는다(2026-12-17 사용자
    요청: "우클릭 출발, 도착을 눌렀을 때는 팝업이 뜨지 않았으면"). 지도에서 고르는 사람은 다른 끝도
    지도에서 고르려는 것이라 창이 지도를 가린다. 비어 있는 쪽은 카드에 빈 줄로 남고, 그 줄을 누르거나
    지도를 다시 오른쪽 클릭해 정한다. 이미 떠 있던 창도 닫는다.
  */
  const handleMapPickEnd = useCallback(
    (role, place) => {
      const origin = role === "origin" ? place : directRoute ? directRoute.origin : null;
      const dest = role === "dest" ? place : directRoute ? directRoute.dest : null;
      applyEnds(origin, dest);
      setPicker(null);
    },
    [directRoute, applyEnds]
  );
  /* 단지 상세의 🧭 — 그 단지를 도착으로 두고, 출발이 아직 없으면 고르는 창을 연다 */
  const handleDirections = useCallback(
    (complex) => {
      const dest = {
        name: complex.apt_nm,
        address: complex.umd_nm || "",
        lon: Number(complex.lon),
        lat: Number(complex.lat),
        apt_seq: complex.apt_seq,
      };
      const origin = directRoute ? directRoute.origin : null;
      applyEnds(origin, dest);
      if (!origin) setPicker({ role: "origin" });
    },
    [directRoute, applyEnds]
  );

  /**
   * 지도 위 "내 단지" 팝업을 열 때 — 목록을 받아 온다.
   *
   * <p>이미 받아 둔 것이 그대로면(그 사이 담기·메모가 바뀌지 않았으면) 다시 부르지 않는다.
   * 팝업은 자주 여닫는 물건이라 열 때마다 부르면 같은 질의가 반복된다.
   */
  const handleOpenMine = useCallback(() => {
    if (mineLoadedRef.current === memberReload && mineRows.length > 0) return;
    setMineLoading(true);
    Promise.all([
      fetchFavorites(),
      // 계획 표가 없으면 묻지 않는다. 실패해도 관심 목록은 그대로 보여 준다
      planReady ? fetchPlans({ status: "PLANNED", from: todayYmd() }).catch(() => null) : null,
    ])
      .then(([res, plans]) => {
        setMineRows((res && res.items) || []);
        setMinePlans((plans && plans.items) || []);
        mineLoadedRef.current = memberReload;
      })
      .catch(() => {
        // 팝업이 비어 보일 뿐이다 — 지도는 그대로 간다
      })
      .finally(() => setMineLoading(false));
  }, [memberReload, mineRows.length, planReady]);

  /** 지도 핀을 누르면 왼쪽 패널에 그 단지를 연다(핀 라벨과 같은 값이 패널에서 자세히 보인다). */
  const handleSelectComplexFromMap = useCallback((pin) => {
    setSelectedComplex({ apt_seq: pin.apt_seq, umd_nm: pin.umd_nm, apt_nm: pin.apt_nm, lon: pin.lon, lat: pin.lat });
    setTab("complex");
    setPanelOpen(true);
  }, []);

  /** 순위에서 지역을 누르면 지도가 그곳으로 간다. */
  const handleSelectRegionFromRanking = (nextSgg) => {
    const found = regions.find((region) => region.sgg_cd === nextSgg);
    if (found && found.sido_cd) setSidoCd(found.sido_cd);
    setSggCd(nextSgg);
    setUmdNm("");
    setFocusRequest({ level: "sgg", code: nextSgg });
  };

  const params = useMemo(
    () => ({ sggCd, umdNm, fromYm, toYm }),
    [sggCd, umdNm, fromYm, toYm]
  );

  // 단지 탭에서만 단지 목록을 받는다(거래 많은 순). 지역·검색어가 바뀌면 다시 받는다.
  useEffect(() => {
    if (tab !== "complex" || !status || !status.ready || !currentType.available || !sggCd) {
      return;
    }
    let alive = true;
    setLoading(true);
    fetchComplexes(activeQueryType, { sggCd, umdNm, q: complexKeyword, limit: 200 })
      .then((data) => alive && setComplexes(data.items || []))
      .catch((e) => alive && setLoadError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [tab, status, currentType.available, activeQueryType, sggCd, umdNm, complexKeyword]);

  const reload = useCallback(() => {
    if (!status || !status.ready || !currentType.available || !fromYm || !toYm) return;
    setLoading(true);
    setLoadError("");

    if (tab === "complex") return; // 단지는 위 전용 효과가 받아 온다

    const jobs = [];
    if (tab === "trade") {
      jobs.push(fetchTradeMonthly(activeQueryType, params).then((d) => setTradeMonthly(d.items || [])));
      jobs.push(fetchTrades(activeQueryType, { ...params, aptNm, limit: 50 }).then((d) => setTrades(d.items || [])));
    } else if (tab === "rent") {
      jobs.push(fetchRentMonthly(activeQueryType, params).then((d) => setRentMonthly(d.items || [])));
    } else {
      // 순위는 고른 시도 안에서 낸다 — 전국은 4.7초, 시도 범위는 0.6초다(실측).
      // 시도를 비우면(전국) 종전처럼 전국 순위를 낸다.
      jobs.push(
        fetchRanking(activeQueryType, { sidoCd, fromYm, toYm, limit: 25 }).then((d) =>
          setRanking(d.items || [])
        )
      );
    }

    Promise.all(jobs)
      .catch((error) => setLoadError(error.message))
      .then(() => setLoading(false));
  }, [status, currentType.available, activeQueryType, tab, params, aptNm, fromYm, toYm, sidoCd]);

  useEffect(() => {
    reload();
  }, [reload]);

  const handleLogout = () => {
    if (window.SjLabAuth) window.SjLabAuth.logout();
  };

  const monthOptions = useMemo(
    () => buildMonthOptions(meta && meta.trade_from_ym, meta && meta.trade_to_ym),
    [meta]
  );

  const selectedRegionName = useMemo(() => {
    if (!sggCd) {
      const sido = sidoList.find((item) => item.sido_cd === sidoCd);
      return sido ? `${sido.sido_nm} 전체` : "전국";
    }
    const region = regions.find((r) => r.sgg_cd === sggCd) || {};
    const parts = [region.sido_nm, region.sgg_nm || sggCd];
    if (umdNm) parts.push(umdNm);
    return parts.filter(Boolean).join(" ");
  }, [regions, sidoList, sidoCd, sggCd, umdNm]);

  return (
    <div style={pageStyle}>
      {/* 조회가 몇 초 걸릴 수 있어(전국 평균 등) 맨 위에 진행 표시를 둔다 */}
      <LoadingBar active={initialLoading || loading} />
      <Header
        propertyTypes={propertyTypes}
        activeType={propertyType}
        onSelectType={(id) => {
          // 소개·문의를 보다가 매물 종류를 누르면 지도 화면으로 돌아온다
          if (id !== propertyType) {
            setPropertyType(id);
            setSelectedComplex(null);
            setComplexAreaM2(null);
            setComplexKeyword("");
            setAptNm("");
          }
          setPage("data");
        }}
        pages={PAGES}
        activePage={page}
        onSelectPage={setPage}
        username={username}
        onLogout={handleLogout}
        hubUrl={resolveHubUrl()}
        onCollapseAnimating={setHeaderAnimating}
      />

      {/* 준비되지 않은 이유를 서버가 알려 주면(detail) 그대로 보여 준다 — "준비되지 않았다"만
          띄우면 접속 설정이 없는 것인지 DB 에 못 붙는 것인지 알 수 없어 확인이 느려진다.
          서버는 접속 문자열·비밀번호를 담지 않고 원인 종류만 내려준다. */}
      {page === "data" && status && !status.ready && (
        <div style={noticeBannerStyle}>
          {status.message}
          {status.detail ? ` — ${status.detail}` : " — 데이터 수집·접속 설정이 끝나면 화면이 채워집니다."}
        </div>
      )}

      {page === "data" && loadError && <div style={errorBannerStyle}>{loadError}</div>}

      <main style={page === "data" ? mapMainStyle : isPhone ? { ...mainStyle, ...mainPhoneStyle } : mainStyle}>
        {page === "about" && <About meta={meta} regionCount={regions.length} logUrl={LOG_URL} />}
        {page === "contact" && <Contact />}
        {page === "mine" && (
          <MyPage
            propertyType={activeQueryType}
            memberReady={memberReady}
            statusKnown={memberStatusKnown}
            targetReady={targetReady}
            reviewReady={reviewReady}
            reviewFileReady={reviewFileReady}
            reviewExtraReady={reviewExtraReady}
            reviewAskingReady={reviewAskingReady}
            planReady={planReady}
            kakaoNotice={kakaoNotice}
            reloadKey={memberReload}
            onChanged={() => setMemberReload((prev) => prev + 1)}
            onSelectComplex={handleSelectComplexFromMyPage}
            onShowRoute={handleShowRoute}
          />
        )}

        {/* 준비 중인 매물 종류를 고르면 그 사실과 남은 일을 설명한다 */}
        {page === "data" && (!currentType.available ? (
          <ComingSoon type={currentType} onGoApartment={() => setPropertyType("apt")} />
        ) : (
          <div style={mapShellStyle}>
            {/* 지도가 본문 전체다 — 헤더만 남기고 호갱노노처럼 지도 위에서 모든 걸 한다 */}
            <EstateMap
              propertyType={activeQueryType}
              fromYm={fromYm}
              toYm={toYm}
              focusRequest={focusRequest}
              complexFocus={complexFocus}
              selectedAptSeq={selectedComplex ? selectedComplex.apt_seq : ""}
              onRegionChange={handleMapRegionChange}
              onSelectComplex={handleSelectComplexFromMap}
              onBoundaryArea={setComplexAreaM2}
              frozen={headerAnimating}
              overlayTop={isPhone ? searchRowHeight : 0}
              pinFilter={pinFilter}
              onPinCount={setPinCount}
              memberMarks={memberMarks}
              visitRoute={visitRoute}
              mapPickReady={roadReady && isLoggedIn()}
              onMapPick={({ role, place }) => handleMapPickEnd(role, place)}
              routeRoad={mapRoad}
              /*
                동선을 화면에 맞출 때 비울 가장자리. 큰 화면은 왼쪽에 패널 + 카드(320px)가 있다.
                폰은 아래에 카드(지도의 42%까지)가, **위에 검색창과 오른쪽 도구 묶음**(배경지도 ·
                조건 · 주변시설)이 있어 그 아래부터 쓴다 — 처음에는 위 여백을 검색창만큼만 줘서
                3번 핀이 도구 묶음 밑에 숨었다(390px 실측).
              */
              routePadding={
                isPhone
                  ? /* 왼쪽은 패널 손잡이(24px)보다 넓게 — 30 이면 430px 에서 1번 핀이 손잡이에 반쯤 가렸다 */
                    [
                      searchRowHeight + 190,
                      40,
                      /* 길찾기 카드를 접어 두었으면 그 한 줄(약 120px)만 비킨다 */
                      directRoute && directionsCollapsed ? 150 : Math.round(window.innerHeight * 0.4) + 16,
                      60,
                    ]
                  : /* 카드는 지도 **아래쪽**에 있으므로 아래로 피한다. 왼쪽으로 피하면 태블릿(768px)
                       에서 패널 + 카드 폭이 지도 폭보다 커져 핀이 화면 밖으로 나갔다(실측) */
                    [90, 90, 320, mapOverlayLeft(panelOpen, Boolean(selectedComplex), isPhone) + 40]
              }
              /* 조건은 **지도 오른쪽 위, 배경지도 아래**에 둔다(2026-11-27 사용자 요청).
                 검색창 옆에 있을 때는 "찾는 것"과 "거르는 것"이 한 줄에 섞여 보였다.
                 값은 여기(App)가 들고 있고 지도는 자리만 내준다 — 거르기는 화면에서 한다. */
              filterSlot={
                <>
                  <PinFilter
                    filter={pinFilter}
                    onChange={setPinFilter}
                    shown={pinCount.shown}
                    total={pinCount.total}
                    /* 내 기록으로 거르는 줄은 **표시를 받을 수 있을 때만** 그린다 —
                       로그인하지 않았으면 늘 0건이 되어 "지도가 비었다" 로 읽힌다 */
                    mineReady={Boolean(memberMarks)}
                  />
                  {/* 주변시설 레이어 — 조건 바로 아래(2026-11-27 사용자 요청) */}
                  <FacilityLayers
                    kinds={facilityKinds}
                    onChange={setFacilityKinds}
                    counts={facilityCounts || {}}
                    ready={facilityReady}
                    availableKinds={status ? status.facilityKinds : null}
                    zoomEnough={facilityCounts !== null}
                  />
                </>
              }
              facilityKinds={facilityKinds}
              onFacilityCounts={setFacilityCounts}
              onPinStatus={(info) =>
                setPinInfo({
                  ready: Boolean(info.coordinates_ready),
                  total: info.complex_total,
                  geocoded: info.complex_geocoded,
                })
              }
            />
            <MapSidePanel
              open={panelOpen}
              /* 단지를 고르면(핀 클릭·목록 클릭) 왼쪽 패널이 그 단지 상세로 바뀐다.
                 단지마다 새로 만든다(key) — 없으면 같은 인스턴스를 재사용해 새 단지 화면에
                 **앞 단지의 표·금액이 잠깐 남는다**(2026-10-21 수정) */
              complexView={
                selectedComplex ? (
                  <ComplexDetail
                    key={selectedComplex.apt_seq}
                    propertyType={activeQueryType}
                    aptSeq={selectedComplex.apt_seq}
                    umdNm={selectedComplex.umd_nm}
                    aptNm={selectedComplex.apt_nm}
                    knownLon={selectedComplex.lon}
                    knownLat={selectedComplex.lat}
                    fromYm={fromYm}
                    toYm={toYm}
                    monthOptions={monthOptions}
                    onChangeFromYm={setFromYm}
                    onChangeToYm={setToYm}
                    areaM2={complexAreaM2}
                    onClose={() => setSelectedComplex(null)}
                    memberReady={memberReady}
                    targetReady={targetReady}
                    reviewReady={reviewReady}
                    reviewFileReady={reviewFileReady}
                    reviewExtraReady={reviewExtraReady}
                    reviewAskingReady={reviewAskingReady}
                    planReady={planReady}
                    onMemberChanged={() => setMemberReload((prev) => prev + 1)}
                    directionsReady={roadReady && isLoggedIn()}
                    onDirections={handleDirections}
                    onSelectComplex={handleSelectComplexFromSearch}
                  />
                ) : null
              }
              mineView={
                <MyEstate
                  propertyType={activeQueryType}
                  memberReady={memberReady}
                  reviewReady={reviewReady}
                  reviewFileReady={reviewFileReady}
                  reviewExtraReady={reviewExtraReady}
                  reviewAskingReady={reviewAskingReady}
                  planReady={planReady}
                  reloadKey={memberReload}
                  onSelectComplex={handleSelectComplexFromSearch}
                  onShowRoute={handleShowRoute}
                />
              }
              onToggle={() => setPanelOpen((prev) => !prev)}
              propertyType={activeQueryType}
              villaMode={propertyType === "villa"}
              villaScope={villaScope}
              onChangeVillaScope={(next) => {
                if (next !== villaScope) {
                  setVillaScope(next);
                  setSelectedComplex(null);
                  setComplexAreaM2(null);
                }
              }}
              regionName={selectedRegionName}
              level={mapLevel}
              tab={tab}
              tabs={PANEL_TABS}
              onSelectTab={setTab}
              sidoList={sidoList}
              sggList={sggList}
              emdList={emdList}
              sidoCd={sidoCd}
              sggCd={sggCd}
              umdNm={umdNm}
              onSelectSido={handleSelectSido}
              onSelectSgg={handleSelectSgg}
              onSelectUmd={handleSelectUmd}
              monthOptions={monthOptions}
              fromYm={fromYm}
              toYm={toYm}
              onChangeFromYm={setFromYm}
              onChangeToYm={setToYm}
              complexes={complexes}
              complexKeyword={complexKeyword}
              onChangeComplexKeyword={setComplexKeyword}
              selectedComplex={selectedComplex}
              onSelectComplex={handleSelectComplexFromList}
              tradeMonthly={tradeMonthly}
              rentMonthly={rentMonthly}
              trades={trades}
              ranking={ranking}
              onSelectRegionFromRanking={handleSelectRegionFromRanking}
              loading={loading}
              pinInfo={pinInfo}
            />

            {/* 전국 단지 검색 — 지도 위 왼쪽 위(2026-11-17 사용자 요청).
                헤더에 있을 때는 헤더를 접으면 함께 사라졌고, 오른쪽 묶음이 꽉 차 둘째 줄로
                밀려 접기 버튼과 겹쳐 보였다. 패널 **다음에** 두어 결과 목록이 패널보다
                위에 그려지게 한다. */}
            <div ref={searchRowRef} style={mapSearchStyle(mapOverlayLeft(panelOpen, Boolean(selectedComplex), isPhone), isPhone, panelOpen)}>
              {/*
                **빈 자리는 클릭을 가로채지 않게 한다**(2026-12-09 사용자 지적: "배경지도
                이미지를 눌러도 안 바뀌고 글자를 눌러야 바뀐다"). 이 줄은 오른쪽 끝까지
                뻗어 있고(`right: 0.75rem`) 쌓임 차례도 배경지도 묶음보다 위라, **눈에
                보이지 않는 빈 칸이 배경지도 미리보기 그림 위를 덮고** 있었다(실측: 그림은
                y 149~191, 이 줄은 140~177 — 위쪽 절반만 가려 글자는 눌렸다).

                줄 자체는 `pointerEvents: none` 으로 두고 **안에 든 것만 다시 켠다** — 폭을
                줄이면 태블릿에서 다시 넘치므로(2026-12-03 기록) 자리는 그대로 두는 쪽이다.
              */}
              <div style={searchItemStyle}>
                <ComplexSearch propertyType={activeQueryType} onSelect={handleSelectComplexFromSearch} />
              </div>
              {/* 담아 둔 단지·메모를 지도를 떠나지 않고 본다(2026-11-25) */}
              <div style={searchItemStyle}>
                <MinePopover
                  enabled={Boolean(memberMarks)}
                  marks={memberMarks}
                  favorites={mineRows}
                  plans={minePlans}
                  loading={mineLoading}
                  onOpen={handleOpenMine}
                  onSelect={handleSelectComplexFromSearch}
                  onGoMyPage={() => setPage("mine")}
                />
              </div>
            </div>

            {/* 같은 날 임장 동선 카드(2026-12-16). 패널 바로 오른쪽 아래 · 폰에서는 화면 아래 */}
            <RouteCard
              route={directRoute ? null : visitRoute}
              left={mapOverlayLeft(panelOpen, Boolean(selectedComplex), isPhone)}
              isPhone={isPhone}
              roadReady={roadReady}
              bikeReady={bikeReady}
              mode={roadMode}
              road={roadRoute}
              onModeChange={setRouteMode}
              onSelectStop={handleSelectComplexFromSearch}
              onClose={() => setVisitRoute(null)}
            />
            {/* 길찾기 카드(2026-12-16). 임장 동선 카드와 같은 자리 — 한 번에 하나만 보인다 */}
            <DirectionsCard
              route={directRoute}
              left={mapOverlayLeft(panelOpen, Boolean(selectedComplex), isPhone)}
              isPhone={isPhone}
              roadReady={roadReady}
              bikeReady={bikeReady}
              mode={routeMode === "transit" ? "transit" : routeMode === "bike" ? roadMode : roadReady ? routeMode : "line"}
              road={roadRoute}
              transitReady={transitReady}
              transit={transitRoute}
              transitIndex={transitIndex}
              onTransitPick={(index) => visitRoute && setTransitPick({ at: visitRoute.at, index })}
              onModeChange={setRouteMode}
              onChangeEnd={(role) => setPicker({ role })}
              onSwap={() => directRoute && applyEnds(directRoute.dest, directRoute.origin)}
              onSelectStop={handleSelectComplexFromSearch}
              collapsed={isPhone && directionsCollapsed}
              onToggleCollapsed={isPhone ? () => setDirectionsCollapsed((prev) => !prev) : undefined}
              onClose={() => setVisitRoute(null)}
            />
            {picker && (
              <DirectionsPicker
                role={picker.role}
                origin={directRoute ? directRoute.origin : null}
                dest={directRoute ? directRoute.dest : null}
                onPick={handlePickEnd}
                onRoleChange={(nextRole) => setPicker({ role: nextRole })}
                onSwap={() => directRoute && applyEnds(directRoute.dest, directRoute.origin)}
                onClose={() => setPicker(null)}
              />
            )}
          </div>
        ))}
      </main>
    </div>
  );
}

export default App;

/**
 * 지도 화면의 본문 — 헤더 아래를 모두 지도가 쓴다.
 *
 * 기존 화면은 가운데 정렬된 카드 묶음이었지만, 지도 기반 서비스에서는 지도가 작아 보이면
 * 아무것도 할 수 없다. 그래서 여백·최대폭을 두지 않고 남은 높이를 전부 준다.
 */
const mapMainStyle = { flex: 1, minHeight: 0, position: "relative" };

const mapShellStyle = { position: "absolute", inset: 0 };

/**
 * 지도 위 검색창 자리.
 *
 * <p>왼쪽 거리는 패널이 정한다(`mapOverlayLeft`) — 패널 폭을 여기 또 적으면 폭을 바꿀 때
 * 한쪽만 고쳐져 겹친다. 패널이 열리고 닫힐 때 <b>같은 곡선·같은 시간으로 함께 움직인다</b>
 * (패널의 `transform` 전환과 맞췄다. 어긋나면 검색창이 패널을 타고 넘는 것처럼 보인다).
 */
const mapSearchStyle = (left, isPhone, panelOpen) => ({
  /*
    **폰에서 패널을 펼치면 감춘다**(2026-12-02). 패널이 화면을 꽉 채우므로 지도가 보이지
    않는데, 지도 위에 두는 검색창·"내 단지" 가 그 위에 떠 **단지 이름을 가렸다**.
    둘 다 패널 안에 같은 기능이 있다(단지 찾기 · "내 단지" 탭).
  */
  display: isPhone && panelOpen ? "none" : "flex",
  position: "absolute",
  top: "0.75rem",
  left: left + 12 + "px",
  /*
    **오른쪽 끝을 모든 폭에서 묶어 둔다**(2026-12-03). 폰에서만 묶었더니 태블릿(768px)에서
    넘쳤다 — 그 폭은 패널이 380px 로 그대로 서는 쪽인데, 패널(380) + 손잡이·여백(36) +
    검색창(272) + "내 단지"(108) 를 더하면 804px 이다(실측).
  */
  right: "0.75rem",
  zIndex: 6,
  transition: "left 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
  // 검색창과 거르개가 한 줄에 선다. `flex-start` 로 두어 거르개 패널이 펼쳐져도
  // 검색창이 아래로 밀리지 않는다(위에서 display 를 정한다).
  alignItems: "flex-start",
  gap: "0.5rem",
  /*
    폰에서는 **줄바꿈을 허용하고 줄어들게** 둔다. 검색창(17rem)과 "내 단지" 단추를 한 줄에
    묶으면 390px 화면을 24px 넘겨 문서가 가로로 넓어졌다(2026-12-02 실측).
  */
  flexWrap: "wrap",
  minWidth: 0,
  /*
    **빈 자리는 클릭을 그냥 통과시킨다**(2026-12-09). 이 줄은 오른쪽 끝까지 뻗어 있고
    `zIndex: 6` 이라 배경지도 고르기(`zIndex: 4`)보다 위에 있다 — 아무것도 그리지 않는
    자리까지 클릭을 먹어 **배경지도 미리보기 그림이 눌리지 않았다.** 안에 든 것은
    `searchItemStyle` 이 다시 켠다.
  */
  pointerEvents: "none",
});

/**
 * 지도 위 검색 줄 안의 실제 내용 — 위에서 끈 클릭을 여기서만 다시 켠다.
 *
 * <p><b>`display: flex` + `minWidth: 0` 을 반드시 함께 둘 것</b>(2026-12-09). 이 상자를
 * 끼우면서 검색창이 <b>flex 항목이 아니게 되어</b> 좁은 화면에서 줄어들지 않았다 —
 * 폭 390px 에서 문서가 414px 로 넓어졌다(실측). 이 상자가 다시 flex 상자가 되면 안의
 * 검색창이 전처럼 줄어든다.
 */
const searchItemStyle = { pointerEvents: "auto", minWidth: 0, display: "flex" };



const pageStyle = { display: "flex", flexDirection: "column", minHeight: "100vh", background: colors.backdrop, color: colors.text };

const noticeBannerStyle = {
  padding: "0.7rem 1.5rem",
  background: colors.warnSoft,
  color: colors.warn,
  fontSize: "0.88rem",
  borderBottom: "1px solid #fde68a",
};

const errorBannerStyle = {
  padding: "0.7rem 1.5rem",
  background: colors.dangerSoft,
  color: colors.danger,
  fontSize: "0.88rem",
  borderBottom: "1px solid #fecaca",
};

const mainStyle = {
  flex: 1,
  padding: "1.9rem 1.5rem 1.5rem",
  maxWidth: "1180px",
  width: "100%",
  margin: "0 auto",
};

/* 폰: 좌우 여백을 줄여 글·카드가 쓸 폭을 넓힌다(390px 에서 48px 은 1/8 이다) */
const mainPhoneStyle = { padding: "1.1rem 0.9rem 1.2rem" };


