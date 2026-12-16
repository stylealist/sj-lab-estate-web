import { useEffect, useRef, useState } from "react";
import { fetchRoadRoute } from "./api";

/** 서버가 한 번에 받는 곳 수. 넘으면 직선으로 보여 준다(서버 `RouteService.MAX_STOPS` 와 같다). */
export const ROAD_MAX_STOPS = 10;

/**
 * 임장 동선의 실제 길을 받아 온다(2026-12-16 사용자 요청: "직선거리가 아니라 외부 길찾기 서비스").
 *
 * <p>순서는 `visitRoute.js` 가 이미 정했다 — 여기서는 그 순서 그대로 구간마다 길을 묻는다.
 * 돌려주는 값은 `{status, data, message}` 이고 `status` 는 `idle`(직선) · `loading` · `ok` ·
 * `error` 다. **실패해도 화면은 직선으로 그대로 보인다** — 길을 못 받았다고 동선이 사라지면 안 된다.
 *
 * <ul>
 *   <li>**받아 온 길은 이 화면에 들고 있는다**(동선 · 방법별). 걷기 ↔ 차를 오가도 다시 묻지
 *       않는다 — 길찾기는 하루 한도가 있다. 실패는 담지 않는다(다시 누르면 다시 묻는다).</li>
 *   <li>동선을 바꾸면(`at`) 앞의 응답이 늦게 와도 버린다.</li>
 * </ul>
 */
export default function useRoadRoute(route, mode) {
  const cacheRef = useRef(new Map());
  const [state, setState] = useState({ key: "", status: "idle" });
  const stops = (route && route.stops) || [];
  const key = route && mode !== "line" && stops.length >= 2 ? `${route.at}:${mode}` : "";

  useEffect(() => {
    if (!key) return undefined;
    if (stops.length > ROAD_MAX_STOPS) {
      setState({
        key,
        status: "error",
        message: `한 번에 ${ROAD_MAX_STOPS}곳까지 길을 찾을 수 있어 직선으로 보여 드립니다.`,
      });
      return undefined;
    }
    const hit = cacheRef.current.get(key);
    if (hit) {
      setState(hit);
      return undefined;
    }
    let alive = true;
    setState({ key, status: "loading" });
    fetchRoadRoute(
      mode,
      stops.map((stop) => ({ lon: stop.point.lon, lat: stop.point.lat }))
    )
      .then((data) => {
        const next = { key, status: "ok", data };
        cacheRef.current.set(key, next);
        if (alive) setState(next);
      })
      .catch((error) => {
        if (!alive) return;
        setState({
          key,
          status: "error",
          code: error.code || "",
          message:
            error.status === 401
              ? "로그인이 풀려 길을 찾지 못했습니다. 다시 로그인해 주세요."
              : error.message || "길을 찾지 못했습니다.",
        });
      });
    return () => {
      alive = false;
    };
    // stops 는 route 에 딸려 있다 — key(route.at + mode)가 바뀔 때만 다시 묻는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!key) return { status: "idle" };
  /*
    받아 둔 길은 **이 자리에서 바로** 꺼낸다(2026-12-16 사용자 지적: "걷기, 차로 바꿀 때 직선이
    잠깐 나왔다가 사라진다"). 위의 effect 를 거쳐 꺼내면 방법을 바꾼 첫 그림에서는 아직 앞
    상태라 "받는 중" 으로 한 번 그려지고, 그 사이 지도에 직선이 보였다.
  */
  const hit = cacheRef.current.get(key);
  if (hit) return hit;
  if (state.key !== key) return { status: "loading" };
  return state;
}
