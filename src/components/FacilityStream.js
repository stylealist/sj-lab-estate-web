import React, { useEffect, useRef, useState } from "react";
import { colors } from "../theme";

/*
  CCTV 영상(2026-12-01 사용자 요청: "cctv 레이어는 클릭시에 cctv가 나오면 좋겠어").

  고속도로 CCTV 는 **HLS**(`.m3u8`) 다. 크롬·엣지는 이 형식을 스스로 틀지 못해
  `hls.js` 가 있어야 한다(사파리만 자체 지원). 지도 서비스가 쓰는 것과 **같은 파일**을
  `src/vendor/hls.js` 에 복사해 두었다 — 같은 영상을 두 사이트가 다르게 틀 이유가 없다.

  **처음 눌렀을 때 한 번만 내려받는다**(`import()`). 1.2MB 라 `bundle.js` 에 넣으면
  CCTV 를 보지 않는 사람까지 내려받는다. 웹팩이 별도 파일로 떼어 둔다.

  **닫으면 반드시 끊는다**(`destroy`). 안 끊으면 창을 닫아도 뒤에서 계속 받아,
  여러 개를 눌러 본 뒤에는 끊긴 스트림이 쌓인다.
*/

// 여러 창이 떠도 모듈은 한 번만 받는다
let hlsModulePromise = null;
const loadHls = () => {
  if (!hlsModulePromise) {
    hlsModulePromise = import(/* webpackChunkName: "hls" */ "../vendor/hls.js").then(
      (m) => m.default || m
    );
  }
  return hlsModulePromise;
};

/*
  **화면이 https 면 영상 주소도 https 로 바꾼다.** 원천이 `http://` 로 주는데 운영은
  `https://sj-lab.co.kr/estate/` 라, 그대로 두면 브라우저가 "섞인 내용" 으로 막아
  아무 소리 없이 검은 화면만 남는다. 지도 서비스도 같은 처리를 한다.
*/
const normalizeUrl = (raw) => {
  const url = String(raw || "").trim();
  if (!/^https?:\/\//i.test(url)) return "";
  if (typeof window !== "undefined" && window.location.protocol === "https:") {
    return url.replace(/^http:/i, "https:");
  }
  return url;
};

function FacilityStream({ url }) {
  const videoRef = useRef(null);
  // "loading" 불러오는 중 · "playing" 재생 · "error" 재생 불가
  const [state, setState] = useState("loading");

  const src = normalizeUrl(url);

  useEffect(() => {
    if (!src) {
      setState("error");
      return undefined;
    }
    setState("loading");

    let alive = true;
    let hls = null;
    const video = videoRef.current;

    // 사파리는 hls.js 없이 바로 튼다
    if (video && video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = src;
      const onReady = () => alive && setState("playing");
      const onFail = () => alive && setState("error");
      video.addEventListener("loadedmetadata", onReady);
      video.addEventListener("error", onFail);
      return () => {
        alive = false;
        video.removeEventListener("loadedmetadata", onReady);
        video.removeEventListener("error", onFail);
        video.removeAttribute("src");
        video.load();
      };
    }

    loadHls()
      .then((Hls) => {
        if (!alive || !videoRef.current) return;
        if (!Hls || !Hls.isSupported()) {
          setState("error");
          return;
        }
        hls = new Hls({ liveDurationInfinity: true });
        hls.loadSource(src);
        hls.attachMedia(videoRef.current);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (alive) setState("playing");
        });
        hls.on(Hls.Events.ERROR, (event, data) => {
          // 끊겼다가 돌아오는 경우가 많아 **치명적인 것만** 실패로 본다
          if (data && data.fatal && alive) setState("error");
        });
      })
      .catch(() => {
        if (alive) setState("error");
      });

    return () => {
      alive = false;
      if (hls) hls.destroy();
    };
  }, [src]);

  return (
    <div style={wrapStyle}>
      <video
        ref={videoRef}
        style={videoStyle}
        autoPlay
        muted
        playsInline
        controls
      />
      {state !== "playing" && (
        <div style={overlayStyle}>
          {state === "loading"
            ? "영상을 불러오는 중…"
            : "지금은 영상을 볼 수 없습니다"}
        </div>
      )}
    </div>
  );
}

const wrapStyle = {
  position: "relative",
  marginTop: "0.45rem",
  borderRadius: "8px",
  overflow: "hidden",
  background: "#000",
  border: `1px solid ${colors.line}`,
  /*
    높이를 px 로 박지 않고 **가로:세로 3:2** 로 잡는다 — 도로 CCTV 는 거의 720×480 이다.
    px 로 박으면 남는 쪽에 검은 띠가 생긴다(처음에 168px 로 두어 좌우에 띠가 생겼다).
  */
  aspectRatio: "3 / 2",
};

const videoStyle = {
  display: "block",
  width: "100%",
  height: "100%",
  background: "#000",
  objectFit: "contain",
};

const overlayStyle = {
  position: "absolute",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  textAlign: "center",
  padding: "0 0.6rem",
  fontSize: "0.76rem",
  lineHeight: 1.5,
  color: colors.textFaint,
  background: "rgba(0, 0, 0, 0.55)",
  pointerEvents: "none",
};

export default FacilityStream;
