/*
  **링크로 받은 임장 보고서**(2026-12-30, `share.html`).

  임장 보고서는 PDF 로 저장해 파일을 건네야만 남에게 보여 줄 수 있었습니다. 같이 집을 보러 다니는
  가족 · 친구는 sj-lab 계정이 없는 경우가 많아, 링크 하나로 계정 없이 열리게 했습니다.

  - **React 를 쓰지 않습니다.** 보고서는 이미 HTML 글로 만드는 코드(`visitReport.js`)가 있고, 같은
    코드를 써야 새 창 보고서와 생김새가 같습니다. 그래서 이 번들은 작습니다.
  - 링크 값은 주소의 `#t=` 뒤에 있습니다. `#` 뒤는 서버 기록에 남지 않습니다.
  - 기록은 **지금 값**입니다. 보낸 사람이 기록을 고치면 다시 열 때 바뀌어 있습니다.
*/
import { fetchSharedReport, sharePhotoUrl } from "./api";
import { sharedReportHtml } from "./components/visitReport";

function tokenFromHash() {
  const hash = window.location.hash.replace(/^#/, "");
  const params = new URLSearchParams(hash);
  return (params.get("t") || "").trim();
}

function showMessage(title, body) {
  const root = document.getElementById("share-root");
  if (!root) return;
  root.innerHTML = "";
  const kicker = document.createElement("div");
  kicker.style.cssText = "font-size:.8rem;letter-spacing:.2em;color:#7cb0f5";
  kicker.textContent = "SJ 임장 노트 · 임장 보고서";
  const head = document.createElement("div");
  head.style.cssText = "margin-top:.8rem;font-size:1.2rem;font-weight:700";
  head.textContent = title;
  const text = document.createElement("p");
  text.style.cssText = "margin:.6rem 0 1.4rem;line-height:1.7;word-break:keep-all;color:rgba(226,232,240,.82);max-width:34rem";
  text.textContent = body;
  const link = document.createElement("a");
  link.href = "./";
  link.textContent = "SJ 임장 노트 둘러보기";
  link.style.cssText =
    "display:inline-block;padding:.55rem 1.1rem;border-radius:999px;color:#fff;text-decoration:none;" +
    "font-weight:600;background:linear-gradient(140deg,#2563eb 0%,#1d4ed8 100%)";
  root.append(kicker, head, text, link);
}

async function main() {
  const token = tokenFromHash();
  if (!token) {
    showMessage("링크가 올바르지 않습니다", "받은 링크를 끝까지 그대로 붙여 넣었는지 확인해 주세요.");
    return;
  }
  let data;
  try {
    data = await fetchSharedReport(token);
  } catch (e) {
    if (e && e.code === "SHARE_REVOKED") {
      showMessage("보낸 사람이 링크를 껐습니다", "보고서를 다시 보려면 새 링크를 받아 주세요.");
    } else if (e && (e.status === 404 || e.code === "NO_SHARE")) {
      showMessage("링크를 찾을 수 없습니다", "받은 링크를 끝까지 그대로 붙여 넣었는지 확인해 주세요.");
    } else {
      showMessage(
        "보고서를 불러오지 못했습니다",
        (e && e.message) || "잠시 뒤 다시 열어 주세요."
      );
    }
    return;
  }
  const html = sharedReportHtml(data, (aptSeq, fileId) => sharePhotoUrl(token, aptSeq, fileId));
  document.open();
  document.write(html);
  document.close();
}

main();
