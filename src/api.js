// 부동산 실거래 API 호출. 데이터는 sj-lab-estate(Spring)의 /estate/** 가 내려준다.
// 2026-10-12 까지는 fast-api-ai 가 내려줬다 — fast-api-ai 는 AI 기능만 담도록 분리했다.

const PREFIX = "/estate";

/**
 * 로컬은 webpack devServer 프록시(/estate → localhost:8100)를 타므로 주소를 붙이지 않는다.
 * 같은 오리진으로 부르는 셈이라 CORS 설정이 필요 없다.
 * 운영은 sj-lab.co.kr 에서 api.sj-lab.co.kr 로 부르며, 게이트웨이가 이미 허용한 오리진이다.
 * (sj-lab-openapi-web 의 getApiBaseUrl 과 같은 규칙)
 */
export function getApiBaseUrl() {
  const hostname = window.location.hostname;
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return "";
  }
  return "https://api.sj-lab.co.kr";
}

function authHeaders() {
  const token = window.SjLabAuth ? window.SjLabAuth.getToken() : null;
  return token ? { Authorization: "Bearer " + token } : {};
}

function buildQuery(params) {
  const search = new URLSearchParams();
  Object.keys(params || {}).forEach((key) => {
    const value = params[key];
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      search.append(key, String(value).trim());
    }
  });
  const query = search.toString();
  return query ? "?" + query : "";
}

/*
  AI 기능(fast-api-ai, 게이트웨이 /fast-api-ai/**). 2026-12-24 비슷한 단지 찾기부터.
  공공 실거래로 만든 결과라 출입증을 싣지 않는다 — 안 실으면 운영에서 사전 확인(preflight) 요청도 생기지 않는다.
*/
const AI_PREFIX = "/fast-api-ai";

async function get(path, params, options = {}) {
  const prefix = options.prefix || PREFIX;
  const response = await fetch(getApiBaseUrl() + prefix + path + buildQuery(params), {
    headers: options.noAuth ? {} : authHeaders(),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (e) {
    data = null;
  }
  if (!response.ok) {
    // FastAPI 는 detail 에 {code, message} 를 담아 보낸다
    const detail = data && data.detail;
    const message =
      (detail && detail.message) ||
      (typeof detail === "string" ? detail : "") ||
      "요청에 실패했습니다 (HTTP " + response.status + ")";
    const error = new Error(message);
    error.status = response.status;
    error.code = (detail && detail.code) || "";
    throw error;
  }
  return data;
}

/**
 * 보내는 요청(POST · PUT · DELETE). <b>회원 기능에서만 쓴다</b> — 실거래 조회는 전부 GET 이다.
 *
 * <p>오류 꺼내는 방식은 `get()` 과 같게 맞춘다. 다르면 화면이 두 가지 오류 모양을 알아야 한다.
 */
async function send(method, path, body, options = {}) {
  const headers = { ...authHeaders() };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(getApiBaseUrl() + (options.prefix || PREFIX) + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (e) {
    data = null;
  }
  if (!response.ok) {
    const detail = data && data.detail;
    const message =
      (detail && detail.message) || "요청에 실패했습니다 (HTTP " + response.status + ")";
    const error = new Error(message);
    error.status = response.status;
    error.code = (detail && detail.code) || "";
    throw error;
  }
  return data;
}

/**
 * 매물 종류. 아파트만 서비스하고 나머지는 준비 중이다.
 *
 * `id` 가 그대로 API 경로 조각이 된다(`/estate/<id>/trade/monthly`) — 국토교통부가 매물
 * 종류별로 다른 API 를 주기 때문에 서버도 종류별로 나뉘어 있다. 새 종류를 열 때는
 * 여기 `available` 을 true 로 바꾸면 화면이 그대로 따라온다(경로를 고칠 필요 없음).
 */
export const PROPERTY_TYPES = [
  {
    id: "apt",
    label: "아파트",
    available: true,
    description: "아파트 매매·전월세 실거래입니다.",
  },
  {
    id: "offi",
    label: "오피스텔",
    available: true,
    description: "오피스텔 매매·전월세 실거래입니다.",
    apiHint: "오피스텔 실거래 API",
  },
  {
    id: "villa",
    label: "빌라 · 다가구",
    available: true,
    description: "연립·다세대(빌라)와 단독·다가구 매매·전월세 실거래를 한곳에서 봅니다.",
    apiHint: "연립다세대·단독다가구 실거래 API",
  },
];

export const VILLA_SUBTYPES = [
  { id: "villa", label: "전체" },
  { id: "rh", label: "빌라 · 연립" },
  { id: "sh", label: "단독 · 다가구" },
];

export function findPropertyType(id) {
  return PROPERTY_TYPES.find((type) => type.id === id) || PROPERTY_TYPES[0];
}

export const fetchStatus = () => get("/status");
export const fetchMeta = (type = "apt") => get(`/${type}/meta`);
export const fetchRegions = (type = "apt") => get(`/${type}/regions`);
// 읍면동 목록. 시군구를 고른 뒤 다음 단계를 그릴 때 부른다(읍면동은 코드가 아니라 이름으로 가린다 —
// 매매·전월세 두 표에 공통으로 있는 키가 이름뿐이다).
export const fetchEmdList = (type, sggCd) => get(`/${type}/regions/emd`, { sggCd });
export const fetchTradeMonthly = (type, params) => get(`/${type}/trade/monthly`, params);
export const fetchRentMonthly = (type, params) => get(`/${type}/rent/monthly`, params);
export const fetchTrades = (type, params) => get(`/${type}/trade`, params);
export const fetchRanking = (type, params) => get(`/${type}/trade/ranking`, params);

// 지도용 지역 경계 + 평균가(GeoJSON). 좌표가 없어도 되는 지도다 — 경계는 이미 DB 에 있다.
// level=sido(전국) / sgg(시군구, sidoCd 로 좁힘) / emd(한 시군구 안의 읍면동).
export const fetchMapRegions = (type, params) => get(`/${type}/map/regions`, params);

// 화면 영역 안의 아파트 단지 핀(GeoJSON Point). bbox 는 EPSG:3857 의 minX,minY,maxX,maxY 다.
// 좌표를 아직 못 받았으면 빈 목록 + coordinates_ready:false 로 온다(오류가 아니다).
export const fetchMapComplexes = (type, params) => get(`/${type}/map/complexes`, params);

// ── 단지(아파트) 단위 ──────────────────────────────────────────────────────
// 단지 키는 apt_seq(예: 11680-218) 다. 서버가 앞 5자리를 시군구 코드로 써서 조회를 좁히므로
// 읍면동(umdNm)까지 함께 넘기면 더 빠르다.
/**
 * 전국 단지 검색 — 이름 일부로 찾는다(헤더 검색창).
 *
 * `fetchComplexes` 는 `sggCd` 가 필수라 **시군구를 먼저 골라야** 단지를 찾을 수 있었다.
 * 이쪽은 지역을 모른 채 "래미안" 만으로 전국에서 찾는다. 응답에 `lon`·`lat` 과
 * `sgg_cd`·`sgg_nm`·`umd_nm` 이 함께 와서, 고른 단지로 지도를 옮기고 지역 조건까지 맞출 수 있다.
 *
 * 서버가 2자 미만이면 빈 목록을 돌려준다(한 글자로 전국을 뒤지지 않게).
 */
export const fetchComplexSearch = (type, q, limit) =>
  get(`/${type}/complexes/search`, { q, limit });
export const fetchComplexes = (type, params) => get(`/${type}/complexes`, params);
export const fetchComplexDetail = (type, aptSeq, umdNm) =>
  get(`/${type}/complexes/${encodeURIComponent(aptSeq)}`, { umdNm });
export const fetchComplexMonthly = (type, aptSeq, params) =>
  get(`/${type}/complexes/${encodeURIComponent(aptSeq)}/monthly`, params);
export const fetchComplexRentMonthly = (type, aptSeq, params) =>
  get(`/${type}/complexes/${encodeURIComponent(aptSeq)}/rent/monthly`, params);
export const fetchComplexTrades = (type, aptSeq, params) =>
  get(`/${type}/complexes/${encodeURIComponent(aptSeq)}/trades`, params);
// 전월세 거래 내역. 매매(`/trades`)와 파라미터·상한이 같다(둘 다 limit 최대 500).
export const fetchComplexRentTrades = (type, aptSeq, params) =>
  get(`/${type}/complexes/${encodeURIComponent(aptSeq)}/rent/trades`, params);

/**
 * 단지 주변 생활 환경 — 종류마다 <b>가장 가까운 한 곳</b>의 이름·거리(직선)와 반경 안 개수.
 *
 * <p>학교는 <b>초·중·고를 나눠</b> 온다. "초등학교를 품은 아파트" 인지는 개수가 아니라
 * **어느 학교가 몇 m 인지**로만 알 수 있다.
 *
 * <p>표가 없거나 권한이 없으면 오류가 아니라 `ready:false`, 좌표를 아직 못 받은 단지는
 * `coordinates_ready:false` 로 온다 — 화면은 그 칸만 숨긴다.
 */
/**
 * 비슷한 단지(2026-12-24, fast-api-ai). 가격대 · 준공 · 평형 · 거래량 · 전세가율 · 주변 시설 거리가
 * 비슷한 단지를 고른다. 20km 안에서만 고르고 가까울수록 · 같은 구일수록 앞에 둔 한 목록이다
 * (범위를 고르는 scope 는 같은 날 없앴다). 서버가 준비 전이면 200 + ready:false 다 — 화면은 그 칸만 숨긴다.
 */
// 매물 종류(apt · offi · villa)마다 따로 견준다(2026-12-24). 빌라는 연립 · 다세대(…-R…)만 되고
// 단독 · 다가구(…-S…)는 서버가 available:false 로 답한다.
export const fetchSimilarComplexes = (propertyType, aptSeq, limit = 5) =>
  get(`/similar/${encodeURIComponent(propertyType)}/${encodeURIComponent(aptSeq)}`, { limit }, { prefix: AI_PREFIX, noAuth: true });

/**
 * 비교 요약(2026-12-28, fast-api-ai). 비교 창의 값(2 ~ 4곳)을 보내 두세 문장을 받는다.
 *
 * <p>`llm` 이 false 면 정해 둔 틀 문장만 곧바로 받고, true 면 작은 언어 모델이 다듬은 문장을 받는다(CPU 에서 10 ~ 30초).
 * 화면은 틀 문장을 먼저 보여 주고 다듬은 문장이 오면 바꾼다. <b>숫자 · 단지 이름만 보낸다</b> — 메모 · 한 줄평 ·
 * 중개사는 싣지 않는다. 언어 모델이 CPU 를 많이 써서 로그인해야 부를 수 있다(출입증을 싣는다).
 */
export const fetchCompareSummary = (propertyType, complexes, llm) =>
  send("POST", "/compare/summary", { property_type: propertyType, llm: !!llm, complexes }, { prefix: AI_PREFIX });

export const fetchComplexNearby = (type, aptSeq) =>
  get(`/${type}/complexes/${encodeURIComponent(aptSeq)}/nearby`);

// 고른 단지의 테두리(연속지적도 필지, GeoJSON Feature).
// 아직 못 받았으면 오류가 아니라 { available: false } 로 온다 — 테두리가 없어도 핀·팝업은 정상이다.
// 핀 응답에 함께 담지 않는다(폴리곤 하나가 수십 KB 라 화면의 300개를 보내면 수 MB 가 된다).
export const fetchComplexBoundary = (type, aptSeq, umdNm) =>
  get(`/${type}/complexes/${encodeURIComponent(aptSeq)}/boundary`, { umdNm });

/**
 * 화면 영역 안의 <b>생활 편의시설</b>(2026-11-27) — 지도 레이어로 켜고 끈다.
 *
 * <p>지도 서비스가 이미 모아 둔 자료를 <b>같은 DB 안에서</b> 읽는다(새로 수집하지 않는다).
 * `bbox` 는 단지 핀과 **같은 형식·같은 좌표계**(EPSG:3857)다. 권한이 아직 없으면 오류가 아니라
 * `ready:false` 로 오고, 그때 화면은 레이어 단추를 숨긴다.
 *
 * @param kinds 켜 둔 종류 목록. 비면 서버가 DB 까지 가지 않고 빈 목록을 돌려준다
 */
export const fetchMapFacilities = (type, bbox, kinds) =>
  get(`/${type}/map/facilities`, { bbox, kinds: (kinds || []).join(",") });

// ---------------------------------------------------------------------------
// 회원 기능 — 즐겨찾기 · 최근 본 단지 · 메모 · 내 정보 (2026-11-24)
//
// 로그인 토큰은 `authHeaders()` 가 알아서 붙인다. **표가 아직 없으면 오류가 아니라
// `ready:false`** 로 오므로, 화면은 `fetchMemberStatus()` 를 먼저 보고 단추를 보일지 정한다.
// ---------------------------------------------------------------------------

/** 회원 기능을 쓸 수 있는 상태인지. 로그인 없이 부를 수 있다. */
export const fetchMemberStatus = () => get("/member/status");

/** 내 정보(계정·개수·새 거래가 있는 단지 수). */
export const fetchMemberMe = () => get("/member/me");

export const fetchFavorites = () => get("/member/favorites");
export const fetchFavoriteKeys = () => get("/member/favorites/keys");
export const addFavorite = (aptSeq, body) =>
  send("POST", `/member/favorites/${encodeURIComponent(aptSeq)}`, body || {});
export const removeFavorite = (aptSeq) =>
  send("DELETE", `/member/favorites/${encodeURIComponent(aptSeq)}`);
/** 그 단지를 열어 봤으니 "새 거래" 표시를 지운다. */
export const markFavoriteSeen = (aptSeq) =>
  send("POST", `/member/favorites/${encodeURIComponent(aptSeq)}/seen`);

// ── 목표가 알림 (2026-11-25) ───────────────────────────────────────────────
//
// 관심 단지에 "얼마가 되면 알려 줘" 를 적어 두면, 그 뒤에 올라온 거래 중 조건을 만족하는
// 것이 있을 때 화면이 배지로 알린다. **밀어 주는 알림이 아니다**(메일·푸시 없음).
//
// 표에 컬럼을 더해야 쓸 수 있어, `fetchMemberStatus()` 의 **`target_ready`** 가 true 일 때만
// 화면에 단추를 보여 준다(컬럼이 없으면 저장이 503 으로 거절된다).

/** 목표가를 정해 둔 관심 단지만 — 지도 표시용(가볍다). */
export const fetchFavoriteTargets = () => get("/member/favorites/targets");

/**
 * 목표가를 정하거나 고친다. 금액은 **만원** 단위이고, 비우면(null·0) 지운다.
 *
 * @param kind   "trade"(매매가) | "jeonse"(전세 보증금)
 * @param dir    "below"(이하로 내려오면) | "above"(이상이면)
 * @param pyeong 분양 평형. 비우면 단지의 모든 평형을 본다
 */
export const saveFavoriteTarget = (aptSeq, { amount, kind, dir, pyeong }) =>
  send("PUT", `/member/favorites/${encodeURIComponent(aptSeq)}/target`, {
    amount: amount === "" || amount == null ? null : amount,
    kind: kind || "trade",
    dir: dir || "below",
    pyeong: pyeong === "" || pyeong == null ? null : pyeong,
  });

export const clearFavoriteTarget = (aptSeq) =>
  send("DELETE", `/member/favorites/${encodeURIComponent(aptSeq)}/target`);

// ── 카카오톡 알림 (2026-11-26) ─────────────────────────────────────────────
//
// 목표가에 닿으면 **카카오톡 "나와의 채팅"** 으로 알려 준다. 사이트에 들어오지 않아도
// 알 수 있는 유일한 길이다(배지는 들어와야 보인다).
//
// **토큰은 화면이 만지지 않는다** — 카카오가 돌려준 `code` 만 서버에 넘기고, 서버가 토큰으로
// 바꿔 보관한다. 화면은 "연결됨/안 됨" 만 안다.

/**
 * 카카오에서 돌아올 주소. **카카오 개발자 화면에 등록한 것과 한 글자도 다르면 안 된다** —
 * 토큰을 받을 때 카카오가 이 값으로 대조한다. 그래서 쿼리·해시를 떼고 끝에 `/` 를 맞춘다.
 */
export function kakaoRedirectUri() {
  const path = window.location.pathname.endsWith("/")
    ? window.location.pathname
    : `${window.location.pathname}/`;
  return `${window.location.origin}${path}`;
}

export const fetchKakaoStatus = () => get("/member/kakao/status");

export const fetchKakaoAuthorizeUrl = () =>
  get("/member/kakao/authorize-url", { redirectUri: kakaoRedirectUri() });

/**
 * 카카오 동의 화면으로 <b>바로 보낸다</b>.
 *
 * <p>연결이 필요한 자리(마이페이지 카드 · 목표가 쪽지 …)마다 같은 코드를 쓰지 않도록 한 곳에
 * 둔다. 주소는 <b>서버가 만든다</b> — 앱 키와 동의항목 이름이 화면에 박히면 키를 바꿀 때
 * 화면까지 다시 배포해야 한다.
 *
 * <p>돌아오는 곳은 <b>지금 보고 있는 주소</b>이고, 돌아온 뒤 화면은 마이페이지를 연다
 * (연결 상태와 시험 보내기가 거기 있다). 그래서 어디서 시작하든 끝나는 자리는 같다.
 */
export async function startKakaoLink() {
  const data = await fetchKakaoAuthorizeUrl();
  if (!data || !data.authorize_url) {
    throw new Error("카카오 연결 주소를 받지 못했습니다.");
  }
  window.location.href = data.authorize_url;
}

/** 동의 화면이 돌려준 `code` 로 연결을 마친다. */
export const linkKakao = (code) =>
  send("PUT", "/member/kakao/link", { code, redirect_uri: kakaoRedirectUri() });

export const unlinkKakao = () => send("DELETE", "/member/kakao/link");

export const setKakaoEnabled = (enabled) =>
  send("PUT", "/member/kakao/enabled", { enabled });

/**
 * 관심 단지의 **새 거래**도 카카오톡으로 받을지(2026-12-08).
 *
 * 목표가 알림(`setKakaoEnabled`)과 **따로**다 — 목표가 도달은 드물지만 새 거래는 흔해,
 * 한 스위치로 묶으면 "목표가만 받고 싶다" 를 고를 수 없다.
 */
export const setKakaoNewDeal = (enabled) =>
  send("PUT", "/member/kakao/new-deal", { enabled });

/** 테스트 메시지 한 통 — 연결됐는지 사용자가 직접 확인한다. */
export const sendKakaoTest = () => send("POST", "/member/kakao/test");

export const fetchRecent = () => get("/member/recent");
export const touchRecent = (aptSeq, body) =>
  send("POST", `/member/recent/${encodeURIComponent(aptSeq)}`, body || {});
export const clearRecent = () => send("DELETE", "/member/recent");

export const fetchNotes = () => get("/member/notes");
export const fetchNote = (aptSeq) => get(`/member/notes/${encodeURIComponent(aptSeq)}`);
/** 빈 내용으로 저장하면 지운다(서버가 그렇게 처리한다). */
export const saveNote = (aptSeq, note, propertyType = "apt") =>
  send("PUT", `/member/notes/${encodeURIComponent(aptSeq)}`, {
    note,
    property_type: propertyType,
  });

/*
  임장 체크리스트(2026-12-01). **목록을 한 번에 받아 단지 키로 찾아 쓴다** — 비교 창이
  단지마다 따로 물으면 창을 열 때 호출이 네 번이 된다. 한 사람의 기록은 많아야 수백 개다.
*/
export const fetchReviews = () => get("/member/reviews");
export const fetchReview = (aptSeq) => get(`/member/reviews/${encodeURIComponent(aptSeq)}`);
/** 점수·방문일·한 줄평을 모두 비워 저장하면 지운다(메모와 같은 규칙, 서버가 처리한다). */
export const saveReview = (aptSeq, body, propertyType = "apt") =>
  send("PUT", `/member/reviews/${encodeURIComponent(aptSeq)}`, {
    ...body,
    property_type: propertyType,
  });
export const deleteReview = (aptSeq) =>
  send("DELETE", `/member/reviews/${encodeURIComponent(aptSeq)}`);

/*
  임장 계획(2026-12-15). 기록은 **다녀온 뒤**에 쓰는 것이라 "가 볼 곳" 을 적을 자리가
  없었다. 목록은 **가까운 날 먼저**로 서버가 정렬해 보낸다 — 화면이 다시 정렬하지 않는다.
*/
export const fetchPlans = (params = {}) => {
  const query = new URLSearchParams();
  if (params.status) query.set("status", params.status);
  if (params.from) query.set("from", params.from);
  const suffix = query.toString();
  return get(`/member/plans${suffix ? `?${suffix}` : ""}`);
};
/**
 * 같은 단지·같은 날이면 덮어쓴다(계획을 하나 더 만들지 않는다, 서버가 처리한다).
 * `notify_kakao` 가 있으면 임장 날 카카오톡 알림이다. 칸이 없으면 서버가 그 값만 무시한다.
 */
export const savePlan = (aptSeq, body, propertyType = "apt") =>
  send("POST", `/member/plans/${encodeURIComponent(aptSeq)}`, {
    ...body,
    property_type: propertyType,
  });
/** 다녀옴 · 취소 · 되돌리기. 날짜·메모는 건드리지 않는다. */
export const updatePlanStatus = (planId, planStatus) =>
  send("PUT", `/member/plans/${planId}/status`, { plan_status: planStatus });
/** 임장 날 카카오톡 알림만 켠다·끈다. 날짜·메모는 그대로다. */
export const setPlanNotify = (planId, on) =>
  send("PUT", `/member/plans/${planId}/notify`, { notify_kakao: on });
export const deletePlan = (planId) => send("DELETE", `/member/plans/${planId}`);

/*
  임장 동선의 실제 길(2026-12-16). 서버가 TMAP 을 대신 불러 준다 — 키를 화면에 두지 않으려고.
  상태(`ready`)는 로그인 없이 묻고, 길찾기는 로그인한 사람만 부른다(하루 한도를 지킨다).
  `stops` 는 돌 순서대로 `{lon, lat}` 이고 `mode` 는 `walk` · `car` 다.
*/
export const fetchRouteStatus = () => get("/member/route/status");
export const fetchRoadRoute = (mode, stops) => send("POST", "/member/route", { mode, stops });
/** 대중교통 경로(2026-12-17, 카카오 전국 → 안 되면 서울 환승경로 수도권). 실패도 200 + ok:false + 이유로 온다. */
export const fetchTransitRoute = (from, to) => send("POST", "/member/route/transit", { from, to });
/** 출발지 찾기 — 역 · 주소 · 건물 이름(2026-12-16). lon·lat 은 그 근처를 먼저 보여 줄 기준점. */
export const searchRoutePlaces = (q, lon, lat) => get("/member/route/places", { q, lon, lat });
/** 지도에서 고른 점의 이름 · 주소(2026-12-16, 오른쪽 클릭으로 출발 · 도착 정하기). */
export const fetchRouteAddress = (lon, lat) => get("/member/route/address", { lon, lat });

/*
  임장 사진·동영상(2026-12-01).

  **내려받기는 `fetch` 로 받아 blob 주소를 만든다** — `<img src>` 나 `<video src>` 는
  헤더를 붙일 수 없는데, 이 파일은 내 것만 볼 수 있어야 해서 토큰이 필요하다. 주소에
  토큰을 실으면 기록(로그·referrer)에 남으므로 쓰지 않는다. 동영상 상한(30MB)이 작은
  것도 이 때문이다 — 통째로 받아 재생한다.
*/
export const uploadReviewFile = (aptSeq, kind, file) => {
  const form = new FormData();
  form.append("kind", kind);
  form.append("file", file);
  return fetch(getApiBaseUrl() + PREFIX + `/member/reviews/${encodeURIComponent(aptSeq)}/files`, {
    method: "POST",
    headers: authHeaders(),
    body: form,
  }).then(async (res) => {
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch (e) {
      body = null;
    }
    if (!res.ok) {
      const detail = body && body.detail;
      throw new Error((detail && detail.message) || "올리지 못했습니다.");
    }
    return body;
  });
};

export const fetchReviewFileBlob = (aptSeq, fileId) =>
  fetch(getApiBaseUrl() + PREFIX + `/member/reviews/${encodeURIComponent(aptSeq)}/files/${fileId}`, {
    headers: authHeaders(),
  }).then((res) => {
    if (!res.ok) throw new Error("첨부를 불러오지 못했습니다.");
    return res.blob();
  });

/** 첨부 한 줄 설명. 비워 저장하면 지운다(메모와 같은 규칙). */
export const saveReviewFileCaption = (aptSeq, fileId, caption) =>
  send("PUT", `/member/reviews/${encodeURIComponent(aptSeq)}/files/${fileId}`, { caption });

export const deleteReviewFile = (aptSeq, fileId) =>
  send("DELETE", `/member/reviews/${encodeURIComponent(aptSeq)}/files/${fileId}`);

/** 로그인했는지 — 토큰이 있는지로만 본다(확인은 서버가 한다). */
/*
  임장 보고서 같이 보기(2026-12-30). 주인은 로그인해서 링크를 만들고 · 보고 · 끈다.
  링크를 받은 사람은 **출입증 없이** 본다 — 링크 값(32자 난수)이 곧 열쇠다.
*/
export const createShare = (items, title) => send("POST", "/member/shares", { items, title });
export const fetchShares = () => get("/member/shares");
export const revokeShare = (shareId) => send("DELETE", `/member/shares/${shareId}`);
export const fetchSharedReport = (token) =>
  get(`/share/${encodeURIComponent(token)}`, null, { noAuth: true });

/** 링크로 받은 사람이 사진을 받는 주소(`<img src>` 에 바로 건다). */
export function sharePhotoUrl(token, aptSeq, fileId) {
  return (
    getApiBaseUrl() +
    PREFIX +
    `/share/${encodeURIComponent(token)}/files/${encodeURIComponent(aptSeq)}/${encodeURIComponent(fileId)}`
  );
}

/**
 * 보낼 링크. 지금 사이트가 놓인 폴더의 `share.html` 이다(운영 `sj-lab.co.kr/estate/share.html`).
 * 링크 값은 **주소 끝 `#` 뒤**에 둔다 — `#` 뒤는 서버 기록 · 다른 사이트로 넘어가는 주소(referrer)에
 * 실리지 않는다.
 */
export function shareLink(token) {
  const base = window.location.href.split("#")[0].split("?")[0];
  const dir = base.endsWith("/") ? base : base.replace(/[^/]*$/, "");
  return `${dir}share.html#t=${encodeURIComponent(token)}`;
}

export function isLoggedIn() {
  return Boolean(window.SjLabAuth && window.SjLabAuth.getToken());
}

// ---------------------------------------------------------------------------
// 표시 도우미 — 원천 금액 단위가 만원이라 그대로 보여 주면 읽기 어렵다
// ---------------------------------------------------------------------------

/** 만원 단위 금액을 "8억 5,000만" 처럼 읽기 쉽게 바꾼다. */
export function formatManwon(manwon) {
  const value = Number(manwon);
  if (!Number.isFinite(value) || value === 0) return "-";
  const eok = Math.floor(value / 10000);
  const rest = Math.round(value % 10000);
  if (eok > 0) {
    return rest > 0 ? `${eok}억 ${rest.toLocaleString()}만` : `${eok}억`;
  }
  return `${rest.toLocaleString()}만`;
}

/**
 * 지도 라벨용 짧은 금액. "12.5억" / "7,800만" 처럼 한 줄에 들어가게 줄인다.
 *
 * 핀과 경계 라벨은 좁은 자리에 수십 개가 함께 뜨므로 `formatManwon()`("8억 5,000만")은 너무 길다.
 */
export function formatManwonShort(manwon) {
  const value = Number(manwon);
  if (!Number.isFinite(value) || value === 0) return "-";
  if (value >= 10000) {
    const eok = value / 10000;
    return `${eok >= 10 ? Math.round(eok) : Math.round(eok * 10) / 10}억`;
  }
  return `${Math.round(value).toLocaleString()}만`;
}

export function formatCount(n) {
  const value = Number(n);
  return Number.isFinite(value) ? value.toLocaleString() : "-";
}

/** 202601 → "26.01" (차트 눈금용) */
export function formatYm(ym) {
  const text = String(ym || "");
  if (text.length !== 6) return text;
  return text.slice(2, 4) + "." + text.slice(4, 6);
}

/** 202601 → "2026년 1월" */
export function formatYmLong(ym) {
  const text = String(ym || "");
  if (text.length !== 6) return text;
  return `${text.slice(0, 4)}년 ${Number(text.slice(4, 6))}월`;
}

export function formatDealDate(row) {
  if (!row || !row.deal_year) return "-";
  const month = String(row.deal_month || "").padStart(2, "0");
  const day = String(row.deal_day || "").padStart(2, "0");
  return `${row.deal_year}-${month}-${day}`;
}

/**
 * 땅 넓이(㎡)를 "12,345㎡ · 3,734평" 으로.
 *
 * 단지가 차지하는 넓이는 ㎡ 와 평을 **함께** 보는 쪽이 익숙하다(아파트 면적은 평으로 말한다).
 */
export function formatArea(m2) {
  const value = Number(m2);
  if (!Number.isFinite(value) || value <= 0) return "-";
  return `${Math.round(value).toLocaleString()}㎡ · ${Math.round(value / 3.3058).toLocaleString()}평`;
}

/** 지도 라벨용 짧은 넓이. 1만㎡ 를 넘으면 "1.2만㎡" 로 줄인다(테두리 안에 들어가야 한다). */
export function formatAreaShort(m2) {
  const value = Number(m2);
  if (!Number.isFinite(value) || value <= 0) return "";
  if (value >= 10000) return `${Math.round((value / 10000) * 10) / 10}만㎡`;
  return `${Math.round(value).toLocaleString()}㎡`;
}

/**
 * 전용면적(㎡)을 **분양 평형**으로. 1평 = 3.3058㎡ 이고, 원천에 공급면적이 없어 통상
 * 전용률 0.75 로 공급면적을 되짚어 환산한다 — 전용 84㎡ 가 25평이 아니라 **34평**이 된다
 * (2026-10-28: 시장에서 부르는 이름과 달라 혼란스럽다는 지적). 서버의 평형 계산
 * (`EstateMapper.xml`)과 **같은 식이어야** 한다.
 *
 * <p>대지·단지 면적에는 쓰지 말 것 — 그건 토지 면적이라 전용률과 무관하다(`formatArea`).
 */
export function toPyeong(m2) {
  const value = Number(m2);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round((value / 3.3058 / 0.75) * 10) / 10;
}
