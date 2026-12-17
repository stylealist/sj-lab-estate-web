import { useEffect, useRef, useState } from "react";
import { fetchTransitRoute } from "./api";

/**
 * 길찾기의 대중교통(2026-12-17 사용자 요청: "길찾기에서 대중교통도 넣어 줄 수 있어?" · "무료로").
 *
 * <p>두 가지를 함께 쓴다.
 * <ul>
 *   <li><b>우리 지도에 그리기</b> — 서버가 <b>카카오맵 대중교통 경로 조회</b>(전국 · 무료 하루
 *       1,000건)를 먼저 묻고, 그것을 쓸 수 없을 때만 공공데이터포털의 서울 환승경로(수도권)로
 *       넘어간다(2026-12-17). 응답의 {@code provider} 가 어느 쪽 답인지 알린다.</li>
 *   <li><b>카카오맵 · 네이버지도로 넘기기</b> — 출발 · 도착을 채운 주소를 연다. 무료이고 한도가
 *       없으며 전국 · 실시간 도착까지 나온다. 키가 없거나 한도를 넘어도 늘 쓸 수 있다.</li>
 * </ul>
 */

/** 좌표는 소수 여섯째 자리까지 — 그보다 길면 주소만 길어진다. */
const fixed = (value) => Number(Number(value).toFixed(6));

/** 주소 조각에 들어가면 안 되는 글자(쉼표 · 빗금)를 뺀 이름. */
function linkName(place) {
  if (!place) return "";
  const name = place.current ? "내 위치" : place.name || "지도에서 고른 곳";
  return String(name).replace(/[,/]/g, " ").trim() || "지도에서 고른 곳";
}

/**
 * 이동 방법에 맞춘 카카오맵 · 네이버지도 길찾기 주소(2026-12-17 사용자 요청: "카카오지도, 네이버지도로 보기도
 * 조그맣게 항시 있으면 좋겠어"). 대중교통 · 차 · 걷기 · 자전거를 그 방법 그대로 연다. 직선(line)은 대중교통으로 연다.
 */
const KAKAO_BY = { transit: "traffic", car: "car", walk: "walk", bike: "bicycle" };
const NAVER_BY = { transit: "transit", car: "car", walk: "walk", bike: "bicycle" };

export function mapLinks(origin, dest, mode) {
  if (!origin || !dest) return null;
  const kakaoEnd = (place) => `${encodeURIComponent(linkName(place))},${fixed(place.lat)},${fixed(place.lon)}`;
  const naverEnd = (place) => `${fixed(place.lon)},${fixed(place.lat)},${encodeURIComponent(linkName(place))},,`;
  return {
    kakao: `https://map.kakao.com/link/by/${KAKAO_BY[mode] || "traffic"}/${kakaoEnd(origin)}/${kakaoEnd(dest)}`,
    naver: `https://map.naver.com/p/directions/${naverEnd(origin)}/${naverEnd(dest)}/-/${NAVER_BY[mode] || "transit"}`,
  };
}

/** 카카오맵 대중교통 길찾기(2026-12-17 실제 브라우저로 확인 — 출발 · 도착이 채워진 결과가 열린다). */
export function kakaoTransitUrl(origin, dest) {
  if (!origin || !dest) return "";
  const end = (place) => `${encodeURIComponent(linkName(place))},${fixed(place.lat)},${fixed(place.lon)}`;
  return `https://map.kakao.com/link/by/traffic/${end(origin)}/${end(dest)}`;
}

/** 네이버지도 대중교통 길찾기(같은 날 확인). 좌표 순서가 카카오와 반대(경도, 위도)다. */
export function naverTransitUrl(origin, dest) {
  if (!origin || !dest) return "";
  const end = (place) => `${fixed(place.lon)},${fixed(place.lat)},${encodeURIComponent(linkName(place))},,`;
  return `https://map.naver.com/p/directions/${end(origin)}/${end(dest)}/-/transit`;
}

/**
 * 대중교통 경로를 받아 온다. 돌려주는 값은 `{status, data, message}` 이고 `status` 는 `idle` ·
 * `loading` · `ok`(서버가 답함 — `data.ok` 가 false 일 수 있다) · `error`(서버에 닿지 못함)다.
 *
 * <p>받은 것은 이 화면에 들고 있는다(같은 길찾기 `at` 마다 한 번). 하루 한도가 있다.
 */
export default function useTransitRoute(route, active) {
  const cacheRef = useRef(new Map());
  const [state, setState] = useState({ key: "", status: "idle" });
  const ready = Boolean(active && route && route.origin && route.dest);
  const key = ready ? String(route.at) : "";

  useEffect(() => {
    if (!key) return undefined;
    if (cacheRef.current.get(key)) return undefined;
    let alive = true;
    setState({ key, status: "loading" });
    fetchTransitRoute(
      { lon: Number(route.origin.lon), lat: Number(route.origin.lat) },
      { lon: Number(route.dest.lon), lat: Number(route.dest.lat) }
    )
      .then((data) => {
        const next = { key, status: "ok", data };
        // 한도에 걸린 답은 담지 않는다 — 내일 다시 누르면 다시 묻는다
        if (data && (data.ok || data.reason === "NO_RESULT" || data.reason === "OUT_OF_AREA" || data.reason === "TOO_CLOSE")) {
          cacheRef.current.set(key, next);
        }
        if (alive) setState(next);
      })
      .catch((error) => {
        if (!alive) return;
        setState({
          key,
          status: "error",
          message:
            error.status === 401
              ? "로그인이 풀려 길을 찾지 못했습니다. 다시 로그인해 주세요."
              : error.message || "대중교통 길을 찾지 못했습니다.",
        });
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!key) return { status: "idle" };
  const hit = cacheRef.current.get(key);
  if (hit) return hit;
  if (state.key !== key) return { status: "loading" };
  return state;
}
