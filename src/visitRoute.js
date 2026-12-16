/*
  같은 날 임장 동선(2026-12-16 사용자 요청: "같은 날 동선 짜기").

  하루에 여러 단지를 볼 때 **어느 순서로 돌고, 단지 사이가 얼마나 떨어져 있는지**를 정한다.
  계획 목록 응답에 단지 좌표(`lon`·`lat`)가 이미 실려 오므로 서버에 새로 묻지 않는다.

  - **시각을 적은 계획은 시각 순서를 따른다.** 사람이 정해 둔 약속(중개사와 10시)을 거리
    때문에 뒤집으면 안 된다.
  - **시각이 없는 계획은 가까운 곳부터 잇는다.** 시각이 있는 마지막 곳에서 출발해 남은 곳 중
    가장 가까운 곳으로 간다. 시각이 하나도 없으면 출발점을 하나씩 바꿔 보고 합계가 가장
    짧은 순서를 고른다(하루에 많아야 열 곳 남짓이라 이 정도면 충분하다).
  - **여기서 재는 거리는 직선거리다.** 순서를 정하는 데만 쓰고, 실제 길(걷기 · 차)은
    서버가 TMAP 에 물어 따로 받는다(`useRoadRoute.js`, 2026-12-16). 길찾기 키가 없거나
    길을 못 찾은 구간은 이 직선거리로 보여 준다.
*/

/** 두 좌표(경위도) 사이의 지구 표면 거리(m). */
export function distanceM(a, b) {
  const rad = Math.PI / 180;
  const lat1 = a.lat * rad;
  const lat2 = b.lat * rad;
  const dLat = lat2 - lat1;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 거리를 사람이 읽는 꼴로(`850m` · `1.2km` · `12km`). */
export function formatDistance(m) {
  const value = Number(m) || 0;
  if (value < 1000) return `${Math.round(value / 10) * 10}m`;
  if (value < 10000) return `${(value / 1000).toFixed(1)}km`;
  return `${Math.round(value / 1000)}km`;
}

/** 걸리는 시간을 사람이 읽는 꼴로(`1분` · `24분` · `1시간 5분`). 1분이 안 돼도 1분으로 적는다. */
export function formatDuration(seconds) {
  const minutes = Math.max(1, Math.round((Number(seconds) || 0) / 60));
  if (minutes < 60) return `${minutes}분`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}시간 ${rest}분` : `${hours}시간`;
}

/** 좌표가 쓸 만한지. 0 · 빈 값은 "아직 좌표를 못 받은 단지" 다. */
function pointOf(row) {
  const lon = Number(row && row.lon);
  const lat = Number(row && row.lat);
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || lon === 0 || lat === 0) return null;
  return { lon, lat };
}

/** 시작점에서 가까운 곳부터 차례로 잇는다(남은 것들의 순서). */
function nearestChain(start, rest) {
  const left = rest.slice();
  const out = [];
  let here = start;
  while (left.length > 0) {
    let best = 0;
    let bestM = Infinity;
    left.forEach((stop, i) => {
      const m = here ? distanceM(here.point, stop.point) : 0;
      if (m < bestM) {
        bestM = m;
        best = i;
      }
    });
    here = left.splice(best, 1)[0];
    out.push(here);
  }
  return out;
}

function totalOf(stops) {
  let sum = 0;
  for (let i = 1; i < stops.length; i += 1) sum += distanceM(stops[i - 1].point, stops[i].point);
  return sum;
}

/**
 * 하루치 계획으로 동선을 만든다.
 *
 * @param rows 같은 날의 계획(계획 목록 응답의 줄 그대로)
 * @return `{ stops, missing, totalM, orderBy }`
 *   - `stops`: 돌 순서대로. 줄마다 `order`(1부터) · `point` · `legM`(앞 곳에서 온 거리, 첫 곳은 null)
 *   - `missing`: 좌표가 없어 지도에 올리지 못한 계획
 *   - `orderBy`: `time`(모두 시각 순) · `distance`(모두 거리 순) · `mixed`(시각 순 뒤에 거리 순)
 */
export function buildRoute(rows) {
  const placed = [];
  const missing = [];
  (rows || []).forEach((row) => {
    const point = pointOf(row);
    if (point) placed.push({ ...row, point });
    else missing.push(row);
  });

  const timed = placed
    .filter((row) => row.plan_time)
    .sort((a, b) => String(a.plan_time).localeCompare(String(b.plan_time)));
  const untimed = placed.filter((row) => !row.plan_time);

  let ordered;
  if (timed.length === 0) {
    // 시각이 하나도 없으면 출발점을 바꿔 가며 가장 짧은 순서를 고른다
    ordered = untimed;
    let bestM = Infinity;
    untimed.forEach((first, i) => {
      const rest = untimed.filter((_, j) => j !== i);
      const chain = [first, ...nearestChain(first, rest)];
      const m = totalOf(chain);
      if (m < bestM) {
        bestM = m;
        ordered = chain;
      }
    });
  } else {
    ordered = [...timed, ...nearestChain(timed[timed.length - 1], untimed)];
  }

  const stops = ordered.map((stop, i) => ({
    ...stop,
    order: i + 1,
    legM: i === 0 ? null : distanceM(ordered[i - 1].point, stop.point),
  }));
  const orderBy = untimed.length === 0 ? "time" : timed.length === 0 ? "distance" : "mixed";
  return { stops, missing, totalM: totalOf(ordered), orderBy };
}

/** 순서를 정한 방법을 글로. */
export const ROUTE_ORDER_TEXT = {
  time: "적어 둔 시각 순서",
  distance: "가까운 곳부터 이은 순서",
  mixed: "시각을 적은 곳 먼저, 나머지는 가까운 순서",
};

/**
 * 갈 예정 계획을 날짜별로 묶는다(날짜 순). 동선은 **두 곳 이상**인 날에만 뜻이 있다.
 * 반환: `[{ date, rows }]`
 */
export function groupByDate(rows) {
  const map = new Map();
  (rows || []).forEach((row) => {
    const key = row.plan_date;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  });
  return [...map.entries()].map(([date, list]) => ({ date, rows: list }));
}
