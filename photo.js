import { peers } from "./sudoku.js";
import { prepareOCR, drawPhoto, detectCorners, validCorners, recognizeDigits } from "./photo-ocr.js";

const $ = selector => document.querySelector(selector);
const svgNS = "http://www.w3.org/2000/svg";

export function setupPhoto(onStart) {
  const section = $("#photo");
  const canvas = $("#photo-canvas");
  const reference = $("#photo-reference");
  const overlay = $("#crop-overlay");
  const crop = $("#photo-crop");
  const edit = $("#photo-edit");
  const board = $("#photo-board");
  const status = $("#photo-status");
  const inputs = [$("#photo-camera"), $("#photo-file")];
  const controls = [$("#photo-recognize"), $("#photo-recrop"), $("#photo-start"), $("#photo-delete")];
  let token = 0;
  let cv = null;
  let corners = [];
  let values = Array(81).fill(0);
  let active = 0;
  let cancelValidation = null;

  function showStatus(message) {
    status.textContent = message;
  }

  function check(id) {
    if (id !== token) throw new DOMException("処理を中止しました。", "AbortError");
  }

  function busy(value) {
    inputs.forEach(input => {
      input.disabled = value;
      input.parentElement.classList.toggle("disabled", value);
    });
    controls.forEach(button => { button.disabled = value; });
    [...board.children, ...$("#photo-keypad").children].forEach(button => { button.disabled = value; });
  }

  function drawOverlay() {
    overlay.setAttribute("viewBox", `0 0 ${canvas.width} ${canvas.height}`);
    overlay.replaceChildren();
    const polygon = document.createElementNS(svgNS, "polygon");
    polygon.setAttribute("points", corners.map(point => `${point.x},${point.y}`).join(" "));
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
          polygon.setAttribute("points", corners.map(item => `${item.x},${item.y}`).join(" "));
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
        polygon.setAttribute("points", corners.map(item => `${item.x},${item.y}`).join(" "));
        circle.setAttribute("cx", point.x);
        circle.setAttribute("cy", point.y);
      });
      overlay.append(circle);
    });
  }

  async function chooseFile(file) {
    if (!file) return;
    const id = ++token;
    busy(true);
    crop.hidden = true;
    edit.hidden = true;
    showStatus("画像を読み込んでいます…");
    try {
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
      if (id === token) showStatus(`写真を読み込めませんでした。${error.message}`);
    } finally {
      if (id === token) busy(false);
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
  inputs.forEach(input => input.addEventListener("change", () => {
    const file = input.files[0];
    input.value = "";
    chooseFile(file);
  }));
  $("#photo-recognize").addEventListener("click", async () => {
    if (!validCorners(corners, canvas.width, canvas.height)) {
      showStatus("四隅が交差しないように、盤面の外枠に合わせてください。");
      return;
    }
    const id = token;
    busy(true);
    try {
      values = await recognizeDigits(cv, canvas, corners, message => { if (id === token) showStatus(message); }, () => check(id));
      check(id);
      active = 0;
      renderEdit();
      crop.hidden = true;
      edit.hidden = false;
      showStatus("認識結果は必ず写真と見比べて修正してください。");
    } catch (error) {
      if (id === token) showStatus(`数字を読み取れませんでした。${error.message}`);
    } finally {
      if (id === token) busy(false);
    }
  });
  $("#photo-delete").addEventListener("click", () => { values[active] = 0; renderEdit(); });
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
        showStatus("数字が重複しているか、解がありません。写真と見比べて修正してください。");
      } else if (count > 1 && !confirm("この問題には複数の解があります。そのまま始めますか？")) {
        showStatus("数字を確認・修正してください。");
      } else if (!onStart(puzzle)) {
        showStatus("ゲームの開始を取り消しました。");
      }
    } catch (error) {
      if (id === token) showStatus(`問題を確認できませんでした。${error.message}`);
    } finally {
      if (id === token) busy(false);
    }
  });

  return {
    open() {
      section.hidden = false;
      showStatus("初回は認識データのダウンロードが必要です。");
    },
    close() {
      token++;
      if (cancelValidation) cancelValidation();
      section.hidden = true;
      crop.hidden = true;
      edit.hidden = true;
      canvas.width = canvas.height = 0;
      reference.width = reference.height = 0;
      $(".photo-reference").open = false;
      overlay.replaceChildren();
      values = Array(81).fill(0);
      corners = [];
      inputs.forEach(input => { input.value = ""; });
      busy(false);
    },
  };
}
