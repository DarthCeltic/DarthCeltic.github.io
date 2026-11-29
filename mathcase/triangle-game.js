(() => {
  "use strict";

  const graph = document.getElementById("triangle-graph");
  if (!graph) return;
  const requestedExample = new URLSearchParams(location.search).get("example");
  if (location.hash === "#triangle-game" || requestedExample === "triangle-sample") {
    const section = graph.closest("details");
    if (section) section.open = true;
  }

  const lines = document.getElementById("triangle-lines");
  const vertices = document.getElementById("triangle-vertices");
  const highlight = document.getElementById("triangle-highlight");
  const list = document.getElementById("triangle-edges");
  const status = document.getElementById("triangle-status");
  const receiptStatus = document.getElementById("triangle-receipt-status");
  const saveReceipt = document.getElementById("triangle-save");
  const loadReceipt = document.getElementById("triangle-load");
  const receiptFile = document.getElementById("triangle-receipt-file");
  const points = [[91, 28], [229, 28], [289, 125], [229, 222], [91, 222], [31, 125]];
  const colors = new Map();
  const edges = [];
  const nodes = [];
  const svgNamespace = "http://www.w3.org/2000/svg";
  let lastResult = null;
  const receiptSchema = "mathcase-ramsey-triangle-receipt-v1";
  const checkerVersion = "triangle-game.js-20261128-receipts";

  const chooser = document.createElement("fieldset");
  chooser.className = "line-picker";
  chooser.hidden = true;
  const legend = document.createElement("legend");
  legend.textContent = "Which line did you mean?";
  const choices = document.createElement("div");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancel";
  chooser.append(legend, choices, cancel);
  graph.after(chooser);
  chooser.addEventListener("keydown", event => {
    if (event.key === "Escape") cancel.click();
  });

  function svg(tag, attributes = {}) {
    const element = document.createElementNS(svgNamespace, tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    return element;
  }

  function announce(message, state = "ready") {
    chooser.hidden = true;
    status.textContent = message;
    status.dataset.state = state;
  }

  function canonical(value) {
    const copy = JSON.parse(JSON.stringify(value));
    delete copy.receipt_sha256;
    return JSON.stringify(copy);
  }

  async function digest(value) {
    const bytes = new TextEncoder().encode(value);
    const result = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function receiptEdges() {
    return edges.map(edge => ({ a: edge.a + 1, b: edge.b + 1, color: colors.get(edge.key) || "" }));
  }

  function setReceiptMessage(message, state = "ready") {
    if (!receiptStatus) return;
    receiptStatus.textContent = message;
    receiptStatus.dataset.state = state;
  }

  function updateReceiptButton() {
    if (saveReceipt) saveReceipt.disabled = !(colors.size === edges.length && lastResult);
  }

  function markTriangle(result) {
    highlight.replaceChildren();
    for (const [i, node] of nodes.entries()) node.classList.toggle("found", Boolean(result?.vertices.includes(i)));
    for (const edge of edges) {
      const found = Boolean(result && result.vertices.includes(edge.a) && result.vertices.includes(edge.b));
      edge.button.classList.toggle("found", found);
      edge.button.textContent = edge.label + (found ? " · triangle" : "");
    }
    if (!result) return;
    const coordinates = result.vertices.map(vertex => points[vertex].join(",")).join(" ");
    highlight.append(
      svg("polygon", { points: coordinates, class: "triangle-halo" }),
      svg("polygon", { points: coordinates, class: "triangle-winner", "data-color": result.color })
    );
  }

  function colorEdge(edge, color) {
    // Keep the visible SVG, numbered controls, and checker input in sync.
    // Sample loading uses this same path as a visitor tap.
    colors.set(edge.key, color);
    edge.control.dataset.color = color;
    edge.button.dataset.color = color;
    edge.label = `${edge.a + 1}–${edge.b + 1} · ${color}`;
    edge.button.textContent = edge.label;
    const accessibleName = `Line ${edge.a + 1} to ${edge.b + 1}, ${color}. Switch color.`;
    edge.control.setAttribute("aria-label", accessibleName);
    edge.title.textContent = accessibleName;
  }

  function flip(edge) {
    const next = colors.get(edge.key) === "red" ? "blue" : "red";
    colorEdge(edge, next);
    lastResult = null;
    updateReceiptButton();
    markTriangle(null);
    const left = edges.length - colors.size;
    announce(left
      ? `${edge.label}. ${colors.size} of ${edges.length} lines colored; ${left} ${left === 1 ? "line still needs" : "lines still need"} a color.`
      : `${edge.label}. All ${edges.length} lines colored. Check this coloring to find a triangle.`);
  }

  for (let a = 0; a < points.length; a++) {
    const [x1, y1] = points[a];
    for (let b = a + 1; b < points.length; b++) {
      const [x2, y2] = points[b];
      const coords = { x1, y1, x2, y2 };
      const name = `Line ${a + 1} to ${b + 1}, uncolored. Choose red.`;
      const control = svg("g", { role: "button", tabindex: "0", class: "graph-edge", "data-color": "empty", "aria-label": name });
      const title = svg("title");
      title.textContent = name;
      control.append(title, svg("line", { ...coords, class: "edge-hit" }), svg("line", { ...coords, class: "edge-ink" }));
      const button = document.createElement("button");
      button.type = "button";
      button.className = "edge-choice";
      const edge = { key: `${a},${b}`, a, b, control, title, button, label: `${a + 1}–${b + 1} · uncolored` };
      button.textContent = edge.label;
      button.addEventListener("click", () => flip(edge));
      control.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        if (!event.repeat) flip(edge);
      });
      edges.push(edge);
      lines.append(control);
      list.append(button);
    }
    const node = svg("g", { class: "graph-vertex" });
    const label = svg("text", { x: x1, y: y1, dy: ".35em", "text-anchor": "middle" });
    label.textContent = a + 1;
    node.append(svg("circle", { cx: x1, cy: y1, r: 13 }), label);
    vertices.append(node);
    nodes.push(node);
  }

  function segmentDistance(pointer, start, end) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const along = ((pointer.x - start.x) * dx + (pointer.y - start.y) * dy) / (dx * dx + dy * dy);
    const t = Math.max(0, Math.min(1, along));
    return Math.hypot(pointer.x - start.x - t * dx, pointer.y - start.y - t * dy);
  }

  function askWhichLine(candidates) {
    choices.replaceChildren();
    for (const edge of candidates) {
      const option = document.createElement("button");
      option.type = "button";
      option.textContent = edge.label;
      option.addEventListener("click", () => {
        flip(edge);
        edge.control.focus({ preventScroll: true });
      });
      choices.append(option);
    }
    cancel.onclick = () => {
      chooser.hidden = true;
      candidates[0].control.focus({ preventScroll: true });
    };
    chooser.hidden = false;
    choices.firstElementChild.focus();
  }

  // A touch-generated click can be retargeted to a nearby SVG hit area.
  // Keep the actual point where the finger lifted for the line-distance calculation.
  let pointerUp = null;
  graph.addEventListener("pointerup", event => {
    if (event.isPrimary && event.button === 0) {
      pointerUp = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    }
  });
  graph.addEventListener("click", event => {
    if (event.detail === 0) {
      const control = event.target.closest(".graph-edge");
      const edge = edges.find(item => item.control === control);
      if (edge) flip(edge);
      return;
    }
    const point = pointerUp && Math.abs(event.timeStamp - pointerUp.time) < 600
      ? pointerUp : { x: event.clientX, y: event.clientY };
    pointerUp = null;
    const screen = graph.getScreenCTM();
    if (!screen) return;
    const displayed = points.map(([x, y]) => new DOMPoint(x, y).matrixTransform(screen));
    const distances = edges.map(edge => ({
      edge,
      distance: segmentDistance(point, displayed[edge.a], displayed[edge.b])
    }));
    const nearest = Math.min(...distances.map(item => item.distance));
    const hitRadius = Math.max(10, 8 * Math.hypot(screen.a, screen.b));
    if (nearest > hitRadius) return;
    // Subpixel rounding makes equal distances differ slightly at a crossing.
    const candidates = distances.filter(item => item.distance <= nearest + 1).map(item => item.edge);
    if (candidates.length === 1) {
      flip(candidates[0]);
      candidates[0].control.focus({ preventScroll: true });
    } else {
      askWhichLine(candidates);
    }
  });

  function loadSample() {
    for (const edge of edges) colorEdge(edge, (edge.a + edge.b) % 2 === 0 ? "red" : "blue");
    lastResult = null;
    updateReceiptButton();
    setReceiptMessage("Sample loaded. Check it before saving a receipt.");
    markTriangle(null);
    announce(`All ${edges.length} lines are colored. Change a line or check this coloring.`);
  }
  document.getElementById("triangle-sample").addEventListener("click", loadSample);
  document.getElementById("triangle-check").addEventListener("click", () => {
    if (colors.size !== edges.length) {
      const remaining = edges.length - colors.size;
      announce(`${colors.size} of ${edges.length} lines colored. Color ${remaining} more ${remaining === 1 ? "line" : "lines"} before checking, or load a sample.`, "error");
      return;
    }
    const result = window.MathCaseActivities.firstMonochromaticTriangle(points.length, colors);
    lastResult = result;
    updateReceiptButton();
    markTriangle(result);
    if (!result) {
      announce("The checker could not find a triangle in this coloring.", "error");
      return;
    }
    const labels = result.vertices.map(vertex => vertex + 1).join(", ");
    announce(`Found a ${result.color} triangle on dots ${labels}. Its three lines have a double outline. This checks this coloring only.`, "success");
    setReceiptMessage("You can save this checked coloring as a small replayable receipt.");
  });

  saveReceipt?.addEventListener("click", async () => {
    if (colors.size !== edges.length || !lastResult) return;
    const receipt = {
      schema_version: receiptSchema,
      checker_version: checkerVersion,
      problem: "R(3,3)=6: every red-blue coloring of six dots has a monochromatic triangle.",
      scope: "one finite six-dot coloring; the result does not inspect larger graphs",
      vertex_count: 6,
      edges: receiptEdges(),
      result: { color: lastResult.color, vertices: lastResult.vertices.map(vertex => vertex + 1) },
      source: { checker: "activities-core.js:firstMonochromaticTriangle", url: "https://github.com/DarthCeltic/MathCase/blob/main/mathcase/activities-core.js" }
    };
    receipt.receipt_sha256 = await digest(canonical(receipt));
    const blob = new Blob([JSON.stringify(receipt, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "mathcase-six-dot-coloring-receipt.json"; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setReceiptMessage("Saved the checked coloring and its result. The receipt can be loaded in a clean session.");
  });

  loadReceipt?.addEventListener("click", () => receiptFile?.click());
  receiptFile?.addEventListener("change", async event => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const receipt = JSON.parse(await file.text());
      if (receipt.schema_version !== receiptSchema || receipt.checker_version !== checkerVersion || !receipt.receipt_sha256) throw new Error("This is not a MathCase six-dot coloring receipt.");
      if (await digest(canonical(receipt)) !== String(receipt.receipt_sha256).toLowerCase()) throw new Error("The receipt fingerprint does not match its contents; it may be altered.");
      if (receipt.vertex_count !== 6 || !Array.isArray(receipt.edges) || receipt.edges.length !== edges.length || !receipt.result || !Array.isArray(receipt.result.vertices)) throw new Error("The receipt is missing its complete six-dot coloring.");
      const incoming = new Map();
      for (const item of receipt.edges) {
        if (!Number.isInteger(item.a) || !Number.isInteger(item.b) || item.a < 1 || item.b > 6 || item.a >= item.b || !["red", "blue"].includes(item.color)) throw new Error("The receipt contains an invalid line.");
        incoming.set(`${item.a - 1},${item.b - 1}`, item.color);
      }
      if (incoming.size !== edges.length) throw new Error("The receipt does not contain all 15 lines.");
      const computed = window.MathCaseActivities.firstMonochromaticTriangle(points.length, incoming);
      if (!computed || computed.color !== receipt.result.color || JSON.stringify(computed.vertices.map(vertex => vertex + 1)) !== JSON.stringify(receipt.result.vertices)) throw new Error("The receipt's result does not match the coloring.");
      // Apply a receipt only after all validation succeeds, so a damaged file
      // cannot partially overwrite the visitor's current coloring.
      for (const edge of edges) colorEdge(edge, incoming.get(edge.key));
      colors.clear();
      for (const [key, color] of incoming) colors.set(key, color);
      lastResult = computed;
      markTriangle(computed);
      updateReceiptButton();
      const labels = computed.vertices.map(vertex => vertex + 1).join(", ");
      announce(`Loaded a checked coloring. It contains a ${computed.color} triangle on dots ${labels}.`, "success");
      setReceiptMessage("Receipt loaded and its fingerprint, all 15 lines, and returned triangle agree.");
    } catch (error) {
      // A rejected file must not leave the result from an earlier coloring on screen.
      // Keep the visitor's current lines intact so they can correct or try again, but
      // clear the checked-result state and disable saving until this coloring is checked.
      lastResult = null;
      markTriangle(null);
      updateReceiptButton();
      const message = error.message || "The coloring receipt could not be loaded.";
      announce(message, "error");
      setReceiptMessage(message, "error");
    }
  });

  if (graph.closest('[data-start-coloring="sample"]') || requestedExample === "triangle-sample") loadSample();
})();
