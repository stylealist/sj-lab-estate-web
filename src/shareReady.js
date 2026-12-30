import { useEffect, useState } from "react";

/*
  보고서 공유를 쓸 수 있는지(2026-12-30, `/member/status` 의 `share_ready`).

  다른 회원 깃발(review_ready 등)은 App 에서 받아 화면마다 props 로 내려보낸다. 공유 버튼은
  비교 창 · 기록 창 · 내 임장 노트에 붙는데, 그 창들은 서너 겹 아래에 있어 props 를 또 하나
  늘리면 다섯 파일을 줄줄이 고쳐야 한다. 그래서 **App 이 받은 값을 여기에 한 번 알리고**
  버튼이 이 값을 읽는다. 요청은 늘지 않는다(App 이 이미 부르는 `/member/status` 하나).
*/
let current = false;
const listeners = new Set();

export function publishShareReady(value) {
  current = Boolean(value);
  listeners.forEach((listener) => listener(current));
}

export function useShareReady() {
  const [ready, setReady] = useState(current);
  useEffect(() => {
    listeners.add(setReady);
    setReady(current);
    return () => listeners.delete(setReady);
  }, []);
  return ready;
}
