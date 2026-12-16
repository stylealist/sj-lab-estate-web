import { colors } from "./theme";

/*
  가운데 창(모달)의 틀(2026-12-16 사용자 요청: "팝업들이 스크롤을 해도 헤더와 아래 버튼 영역은
  고정되어 있으면 좋겠어").

  종전에는 창 **전체**가 한 덩어리로 스크롤돼, 긴 기록을 적다 보면 제목과 닫기(✕)가 위로
  사라지고 저장 버튼은 맨 아래까지 내려가야 보였다. 이제 창은 세 칸이다.
    - 머리(sheetHead): 늘 위에 붙어 있다
    - 몸통(sheetBody): 이 칸만 스크롤한다
    - 발(sheetFoot): 저장 · 닫기 같은 버튼이 늘 아래에 붙어 있다
  창 바탕의 폭 · 둥근 모서리 · 그림자는 각 창 것을 그대로 쓰고 `sheetFrame` 으로 감싼다.
*/
export function sheetFrame(base) {
  return {
    ...base,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    padding: 0,
  };
}

export function sheetHead(padX = "1.1rem") {
  return {
    flexShrink: 0,
    padding: `0.95rem ${padX} 0.7rem`,
    borderBottom: `1px solid ${colors.line}`,
  };
}

export function sheetBody(padX = "1.1rem") {
  return {
    flex: "1 1 auto",
    minHeight: 0,
    overflowY: "auto",
    overscrollBehavior: "contain",
    padding: `0.8rem ${padX} 0.9rem`,
  };
}

export function sheetFoot(padX = "1.1rem") {
  return {
    flexShrink: 0,
    padding: `0.65rem ${padX} 0.8rem`,
    borderTop: `1px solid ${colors.line}`,
  };
}
