import { peers } from "./sudoku.js";
import { prepareOCR, drawPhoto, detectCorners, validCorners, recognizeDigits } from "./photo-ocr.js";

const $ = selector => document.querySelector(selector);
const svgNS = "http://www.w3.org/2000/svg";

export function setupPhoto(onStart) {
  const section = $("#photo");
  const canvas = $("#photo-canvas");
  const reference = $("#photo-reference");
  const thumbnail = $("#photo-thumbnail");
  const preview = $("#photo-preview");
  const dialog = $("#photo-dialog");
  const overlay = $("#crop-overlay");
  const crop = $("#photo-crop");
  const edit = $("#photo-edit");
  const board = $("#photo-board");
  const status = $("#photo-status");
  const statusArea = $("#photo-status-area");
  const spinner = $("#photo-spinner");
  const progressBar = $("#photo-progress");
  const cameraInput = $("#photo-camera");
  const inputs = [cameraInput, $("#photo-file")];
  const controls = [$("#photo-recognize"), $("#photo-recrop"), $("#photo-start"), $("#photo-delete"), preview];
  let token = 0;
  let source = "photo";
  let cv = null;
  let corners = [];
  let values = Array(81).fill(0);
  let active = 0;
  let cancelValidation = null;

  function showStatus(message) {
    status.textContent = message;
  }

  function showProgress(message, completed, total) {
    showStatus(message);
    progressBar.hidden = !(Number.isInteger(total) && total > 0);
    if (!progressBar.hidden) {
      progressBar.max = total;
      progressBar.value = completed;
    }
  }

  function check(id) {
    // 画面を閉じた後や別の写真を選んだ後に、古い非同期処理が画面を更新しないようにする。
    if (id !== token) throw new DOMException("処理を中止しました。", "AbortError");
  }

  function busy(value, photoProcessing = false) {
    inputs.forEach(input => {
      input.disabled = value;
      input.parentElement.classList.toggle("disabled", value);
    });
    controls.forEach(button => { button.disabled = value; });
    [...board.children, ...$("#photo-keypad").children].forEach(button => { button.disabled = value; });
    statusArea.classList.toggle("processing", value && photoProcessing);
    spinner.hidden = !(value && photoProcessing);
    progressBar.hidden = true;
  }

  function drawOverlay() {
    overlay.setAttribute("viewBox", `0 0 ${canvas.width} ${canvas.height}`);
    overlay.replaceChildren();
    const polygon = document.createElementNS(svgNS, "polygon");
    const updatePolygon = () => {
      polygon.setAttribute("points", corners.map(point => `${point.x},${point.y}`).join(" "));
    };
    updatePolygon();
    overlay.append(polygon);
    const labels = ["左上", "右上", "右下", "左下"];
    corners.forEach((point, index) => {
      const circle = document.createElementNS(svgNS, "circle");
      circle.setAttribute("cx", point.x);
      circle.setAttribute("cy", point.y);
      circle.setAttribute("r", Math.max(canvas.width, canvas.height) * 0.035);
      circle.setAttribute("tabindex", "0");
      circle.setAttribute("role", "slider");
      circle.setAttribute("aria-label", `${labels[index]}の角。矢印キーで移動`);
      circle.addEventListener("pointerdown", event => {
        event.preventDefault();
        overlay.setPointerCapture(event.pointerId);
        const move = next => {
          const rect = overlay.getBoundingClientRect();
          corners[index] = {
            x: Math.max(0, Math.min(canvas.width, (next.clientX - rect.left) * canvas.width / rect.width)),
            y: Math.max(0, Math.min(canvas.height, (next.clientY - rect.top) * canvas.height / rect.height)),
          };
          updatePolygon();
          circle.setAttribute("cx", corners[index].x);
          circle.setAttribute("cy", corners[index].y);
        };
        const end = () => {
          overlay.removeEventListener("pointermove", move);
          overlay.removeEventListener("pointerup", end);
          overlay.removeEventListener("pointercancel", end);
        };
        overlay.addEventListener("pointermove", move);
        overlay.addEventListener("pointerup", end);
        overlay.addEventListener("pointercancel", end);
      });
      circle.addEventListener("keydown", event => {
        const step = Math.max(canvas.width, canvas.height) / 100;
        if (event.key === "ArrowLeft") point.x = Math.max(0, point.x - step);
        else if (event.key === "ArrowRight") point.x = Math.min(canvas.width, point.x + step);
        else if (event.key === "ArrowUp") point.y = Math.max(0, point.y - step);
        else if (event.key === "ArrowDown") point.y = Math.min(canvas.height, point.y + step);
        else return;
        event.preventDefault();
        updatePolygon();
        circle.setAttribute("cx", point.x);
        circle.setAttribute("cy", point.y);
      });
      overlay.append(circle);
    });
  }

  async function chooseFile(file) {
    if (!file) return;
    const id = ++token;
    busy(true, true);
    crop.hidden = true;
    edit.hidden = true;
    statusArea.classList.remove("camera-launching");
    showStatus("写真を受け取りました。画像を読み込んでいます…");
    let failed = false;
    try {
      // 元画像を描画する前にキャンセルを確認し、古い読み込み結果による上書きを防ぐ。
      const temporary = document.createElement("canvas");
      await drawPhoto(file, temporary);
      check(id);
      ({ cv } = await prepareOCR(message => { if (id === token) showStatus(message); }, () => check(id)));
      check(id);
      canvas.width = temporary.width;
      canvas.height = temporary.height;
      canvas.getContext("2d").drawImage(temporary, 0, 0);
      const scale = Math.min(1, 1000 / Math.max(canvas.width, canvas.height));
      reference.width = Math.round(canvas.width * scale);
      reference.height = Math.round(canvas.height * scale);
      reference.getContext("2d").drawImage(canvas, 0, 0, reference.width, reference.height);
      thumbnail.width = reference.width;
      thumbnail.height = reference.height;
      thumbnail.getContext("2d").drawImage(reference, 0, 0, thumbnail.width, thumbnail.height);
      showStatus("盤面の位置を確認しています…");
      await new Promise(resolve => setTimeout(resolve, 0));
      check(id);
      corners = detectCorners(cv, canvas);
      if (corners) {
        showStatus("検出した枠を確認し、必要なら四隅を調整してください。");
      } else {
        corners = [
          { x: canvas.width * .1, y: canvas.height * .1 },
          { x: canvas.width * .9, y: canvas.height * .1 },
          { x: canvas.width * .9, y: canvas.height * .9 },
          { x: canvas.width * .1, y: canvas.height * .9 },
        ];
        showStatus("盤面を自動検出できませんでした。四隅を手動で合わせてください。");
      }
      drawOverlay();
      crop.hidden = false;
    } catch (error) {
      if (id === token) {
        showStatus(`写真を読み込めませんでした。${error.message}`);
        failed = true;
      }
    } finally {
      if (id === token) {
        busy(false);
        if (failed) status.scrollIntoView({ block: "nearest" });
      }
    }
  }

  function renderEdit() {
    [...board.children].forEach((cell, index) => {
      const value = values[index];
      const row = Math.floor(index / 9);
      cell.textContent = value || "";
      cell.classList.toggle("active", index === active);
      cell.classList.toggle("error", Boolean(value) && values.some((other, otherIndex) => other === value && peers(index, otherIndex)));
      cell.setAttribute("aria-pressed", String(index === active));
      cell.setAttribute("aria-label", `${row + 1}行${index % 9 + 1}列、${value || "空白"}`);
    });
  }

  for (let index = 0; index < 81; index++) {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "cell";
    if (Math.floor(index / 9) === 2 || Math.floor(index / 9) === 5) cell.classList.add("box-bottom");
    if (Math.floor(index / 9) === 8) cell.classList.add("last-row");
    cell.addEventListener("click", () => { active = index; renderEdit(); });
    board.append(cell);
  }
  for (let digit = 1; digit <= 9; digit++) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = digit;
    button.setAttribute("aria-label", `${digit}に修正`);
    button.addEventListener("click", () => { values[active] = digit; renderEdit(); });
    $("#photo-keypad").append(button);
  }
  cameraInput.addEventListener("click", () => {
    statusArea.classList.add("camera-launching");
    showStatus("カメラを起動します。撮影後、「写真を使用」などで確定してください。");
  });
  cameraInput.addEventListener("cancel", () => {
    statusArea.classList.remove("camera-launching");
    showStatus("撮影をキャンセルしました。");
  });
  inputs.forEach(input => input.addEventListener("change", () => {
    const file = input.files[0];
    input.value = "";
    statusArea.classList.remove("camera-launching");
    chooseFile(file);
  }));
  $("#photo-recognize").addEventListener("click", async () => {
    if (!validCorners(corners, canvas.width, canvas.height)) {
      showStatus("四隅が交差しないように、盤面の外枠に合わせてください。");
      return;
    }
    const id = token;
    busy(true, true);
    showStatus("写真から数字を探しています…");
    let failed = false;
    try {
      await new Promise(resolve => setTimeout(resolve, 0));
      check(id);
      values = await recognizeDigits(cv, canvas, corners, (...args) => { if (id === token) showProgress(...args); }, () => check(id));
      check(id);
      active = 0;
      renderEdit();
      crop.hidden = true;
      edit.hidden = false;
      showStatus("認識結果は必ず写真と見比べて修正してください。");
    } catch (error) {
      if (id === token) {
        showStatus(`数字を読み取れませんでした。${error.message}`);
        failed = true;
      }
    } finally {
      if (id === token) {
        busy(false);
        if (failed) status.scrollIntoView({ block: "nearest" });
      }
    }
  });
  $("#photo-delete").addEventListener("click", () => { values[active] = 0; renderEdit(); });
  preview.addEventListener("click", () => dialog.showModal());
  $("#photo-dialog-close").addEventListener("click", () => dialog.close());
  $("#photo-recrop").addEventListener("click", () => {
    edit.hidden = true;
    crop.hidden = false;
    showStatus("範囲を調整してから再度読み取ってください。");
  });
  $("#photo-start").addEventListener("click", async () => {
    const id = token;
    const puzzle = [...values];
    busy(true);
    showStatus("問題に解があるか確認しています…");
    try {
      const count = await new Promise((resolve, reject) => {
        const worker = new Worker("./validate-worker.js", { type: "module" });
        // 画面を閉じた場合も探索を停止し、待機中の Promise を完了させる。
        const finish = () => { worker.terminate(); cancelValidation = null; };
        cancelValidation = () => { finish(); reject(new DOMException("処理を中止しました。", "AbortError")); };
        worker.onmessage = ({ data }) => {
          finish();
          if (data.error) reject(new Error(data.error));
          else resolve(data.count);
        };
        worker.onerror = event => { finish(); reject(new Error(event.message)); };
        worker.postMessage(puzzle);
      });
      check(id);
      if (count === 0) {
        showStatus(source === "photo"
          ? "数字が重複しているか、解がありません。写真と見比べて修正してください。"
          : "数字が重複しているか、解がありません。入力した数字を修正してください。");
      } else if (count > 1 && !confirm("この問題には複数の解があります。そのまま始めますか？")) {
        showStatus("数字を確認・修正してください。");
      } else if (!onStart(puzzle, source)) {
        showStatus("ゲームの開始を取り消しました。");
      }
    } catch (error) {
      if (id === token) showStatus(`問題を確認できませんでした。${error.message}`);
    } finally {
      if (id === token) busy(false);
    }
  });

  return {
    open(mode) {
      source = mode;
      const manual = source === "manual";
      section.hidden = false;
      $("#photo-title").textContent = manual ? "問題を手入力" : "写真から読み込み";
      $("#photo-intro").textContent = manual
        ? "空白の盤面に、問題の数字を入力してください。"
        : "盤面全体が写るように撮影してください。写真は端末内だけで処理します。";
      $("#photo-choices").hidden = manual;
      $("#photo-edit-title").textContent = manual ? "問題の数字を入力" : "読み取り結果を確認";
      $("#photo-edit-help").textContent = manual
        ? "マスを選んで数字を入力してください。重複した数字は赤く表示されます。"
        : "写真と見比べて、間違いや抜けを修正してください。マスを選んで数字を入力できます。";
      board.setAttribute("aria-label", manual ? "手入力する問題の編集" : "読み取った問題の編集");
      $("#photo-keypad").setAttribute("aria-label", manual ? "問題の数字を入力" : "読み取った数字を修正");
      [...$("#photo-keypad").children].forEach((button, index) => {
        button.setAttribute("aria-label", manual ? `${index + 1}を入力` : `${index + 1}に修正`);
      });
      preview.hidden = manual;
      edit.classList.toggle("manual", manual);
      $("#photo-recrop").hidden = manual;
      $("#photo-actions").classList.toggle("manual", manual);
      edit.hidden = !manual;
      if (manual) {
        values = Array(81).fill(0);
        active = 0;
        renderEdit();
      }
      showStatus(manual ? "入力した数字は、ゲーム開始後に固定されます。" : "初回は認識データのダウンロードが必要です。");
    },
    close() {
      token++;
      if (cancelValidation) cancelValidation();
      section.hidden = true;
      crop.hidden = true;
      edit.hidden = true;
      canvas.width = canvas.height = 0;
      reference.width = reference.height = 0;
      thumbnail.width = thumbnail.height = 0;
      statusArea.classList.remove("camera-launching");
      if (dialog.open) dialog.close();
      overlay.replaceChildren();
      values = Array(81).fill(0);
      corners = [];
      inputs.forEach(input => { input.value = ""; });
      busy(false);
    },
  };
}
