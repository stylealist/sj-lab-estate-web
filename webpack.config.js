const path = require("path");
const HtmlWebpackPlugin = require("html-webpack-plugin");

module.exports = {
  /*
    두 페이지다(2026-12-30). `main` 은 지금까지의 사이트(로그인 확인 코드가 든 index.html),
    `share` 는 링크로 받은 임장 보고서(`share.html`, 로그인 없이 연다). 공유 페이지에 사이트 번들을
    싣지 않으려고 입구를 나눴다.
  */
  entry: {
    main: "./src/index.js",
    share: "./src/share.js",
  },
  output: {
    path: path.resolve(__dirname, "build"),
    // 사이트 번들 이름은 그대로 bundle.js 다 — 배포 확인(Jenkins · check-prod-sites)이 이 이름을 본다
    filename: (pathData) => (pathData.chunk.name === "main" ? "bundle.js" : "[name].js"),
    /*
      떼어 낸 조각(지금은 CCTV 재생용 `hls.js` 하나)의 파일 이름.
      **해시를 붙이지 않는다** — 정적 배포가 폴더를 통째로 덮어쓰는 방식이라 이름이 매번
      바뀌면 지난 파일이 쌓인다. 이름이 고정이면 같은 자리를 덮어쓴다.
    */
    chunkFilename: "[name].js",
    // 운영은 sj-lab.co.kr/estate/ 하위에서 서빙되므로 상대 경로로 뽑는다.
    publicPath: "",
    clean: true,
  },
  module: {
    rules: [
      {
        test: /\.(js|jsx)$/,
        exclude: /node_modules/,
        use: {
          loader: "babel-loader",
        },
      },
      /*
        주변시설 아이콘(2026-11-27). **지도 서비스(`sj-lab-mapservice`)와 같은 PNG** 를 쓴다 —
        두 사이트에서 같은 시설이 다른 그림으로 보이면 같은 데이터라는 것이 읽히지 않는다.

        `asset/inline` 이라 **번들 안에 글자로 들어간다**(여섯 개 합쳐 12KB). 파일로 뽑으면
        운영 정적 배포에 복사 단계가 하나 더 생기고(그 폴더가 비면 아이콘만 깨진다),
        복사 플러그인을 새로 들이지 않아도 된다 — 웹팩 5 에 들어 있는 기능이다.
      */
      {
        test: /\.png$/,
        type: "asset/inline",
      },
    ],
  },
  resolve: {
    extensions: [".js", ".jsx"],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: "./public/index.html",
      favicon: "./public/favicon.svg",
      chunks: ["main"],
    }),
    // 링크로 받은 임장 보고서. **로그인 확인 코드가 없는 틀**을 쓴다(계정 없는 사람이 연다)
    new HtmlWebpackPlugin({
      template: "./public/share.html",
      filename: "share.html",
      favicon: "./public/favicon.svg",
      chunks: ["share"],
    }),
  ],
  devServer: {
    static: {
      directory: path.join(__dirname, "public"),
    },
    port: 4200,
    open: true,
    hot: true,
    historyApiFallback: true,
    // 로컬에서는 API 호출을 게이트웨이(8100)로 넘긴다. 같은 오리진으로 부르는 셈이라
    // CORS 설정이 필요 없다(sj-lab-openapi-web 과 같은 방식).
    // 조회 서버(sj-lab-estate)를 따로 띄워 바로 확인할 때는 대상을 그 포트로 바꾼다.
    //   ESTATE_PROXY_TARGET=http://localhost:8120 npm start
    proxy: {
      // 접속 기록(2026-12-18) — 로그인 확인 코드가 사이트를 열 때 한 번 보낸다. POST 라 Origin 을 떼야
      // 게이트웨이 CORS(4100 · 4200 없음)에 걸리지 않는다.
      "/admin/visits": {
        target: "http://localhost:8100",
        changeOrigin: true,
        onProxyReq: (proxyReq) => proxyReq.removeHeader("origin"),
      },
      // 공지(2026-12-22) — 로그인 확인 코드가 사이트를 열 때 받아 화면 아래쪽에 띄운다. GET 이라 Origin 이 붙지 않는다.
      "/admin/notices": {
        target: "http://localhost:8100",
        changeOrigin: true,
      },
      // AI 기능(fast-api-ai, 2026-12-24 비슷한 단지 찾기). 게이트웨이 /fast-api-ai/** 로 넘긴다.
      // 서버만 따로 띄워 볼 때는 AI_PROXY_TARGET=http://localhost:8000 npm start
      "/fast-api-ai": {
        target: process.env.AI_PROXY_TARGET || "http://localhost:8100",
        changeOrigin: true,
        // 비교 요약(2026-12-28)이 POST 라 Origin 을 떼야 게이트웨이 CORS(4200 없음)에 걸리지 않는다(아래 /estate 와 같은 까닭)
        onProxyReq: (proxyReq) => proxyReq.removeHeader("origin"),
      },
      "/estate": {
        target: process.env.ESTATE_PROXY_TARGET || "http://localhost:8100",
        changeOrigin: true,
        /*
          **Origin 헤더를 떼고 넘긴다**(2026-11-25). 떼지 않으면 관심 담기·메모가 403 이다.

          브라우저는 같은 오리진이라도 **GET·HEAD 가 아닌 요청에는 Origin 을 붙인다**(규격).
          그래서 프록시를 거쳐도 게이트웨이는 `Origin: http://localhost:4200` 을 받는데,
          게이트웨이의 CORS 허용 목록(`[/**]`)에는 4000 과 운영 도메인만 있어 4200 은 403 이다.
          `changeOrigin` 은 **Host** 만 바꾸고 Origin 은 건드리지 않아 이것을 막지 못한다.

          **이 화면이 쓰기를 처음 하게 된 2026-11-24(회원 기능) 전까지 드러나지 않았다** —
          조회는 전부 GET 이라 Origin 이 아예 붙지 않아 CORS 검사를 타지 않았다.

          프록시가 보내는 것은 실제로 브라우저가 아니라 **dev server 가 서버에서 보내는 요청**
          이므로, Origin 이 없는 것이 사실에 맞다. 게이트웨이에 4200 을 넣는 방법도 있지만
          개발 전용 주소를 운영 설정에 남기지 않으려고 이쪽을 택했다.
          **운영은 영향이 없다** — `https://sj-lab.co.kr` 는 이미 허용 목록에 있다.
        */
        onProxyReq: (proxyReq) => proxyReq.removeHeader("origin"),
      },
    },
  },
  mode: "development",
};
