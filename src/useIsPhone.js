import { useEffect, useState } from "react";

/*
  **휴대폰 폭인지**(2026-12-02).

  이 화면은 CSS 파일 없이 **인라인 스타일만** 쓰므로 미디어 쿼리를 적을 자리가 없다.
  그래서 `matchMedia` 로 직접 보고, 값이 바뀌면 다시 그린다 — 이미 같은 방법을
  `EstateMap` 이 "움직임 줄이기" 설정에 쓰고 있다.

  **기준은 760px이다.** 왼쪽 패널이 380~420px 이라 그보다 좁으면 패널이 지도를 거의
  다 덮는다 — "패널과 지도를 나란히 둘 수 있느냐" 가 이 화면의 갈림길이다.

  서버에서 그릴 때(window 없음)를 대비해 기본값은 **데스크톱**이다 — 좁은 쪽을 기본으로
  두면 큰 화면에서 잠깐 좁은 모양이 비친다.
*/
export const PHONE_MAX_WIDTH = 760;

const query = `(max-width: ${PHONE_MAX_WIDTH}px)`;

function read() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(query).matches;
}

/**
 * 지금 한 번만 보고 싶을 때(첫 상태값 등). 다시 그리지 않으므로 <b>초기값에만</b> 쓴다.
 */
export function readIsPhoneOnce() {
  return read();
}

export default function useIsPhone() {
  const [isPhone, setIsPhone] = useState(read);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const mq = window.matchMedia(query);
    const onChange = (event) => setIsPhone(event.matches);
    // 사파리 14 이하는 addEventListener 가 없다 — 둘 다 받아 둔다
    if (mq.addEventListener) {
      mq.addEventListener("change", onChange);
    } else {
      mq.addListener(onChange);
    }
    setIsPhone(mq.matches);
    return () => {
      if (mq.removeEventListener) {
        mq.removeEventListener("change", onChange);
      } else {
        mq.removeListener(onChange);
      }
    };
  }, []);

  return isPhone;
}
