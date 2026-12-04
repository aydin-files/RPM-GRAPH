"use strict";

const get = (id) => document.getElementById(id);
const canvas = get("chart");
const paint = canvas.getContext("2d");
const lastSample = (samples) => samples[samples.length - 1];
const chartEnd = (samples) => Math.max(10, lastSample(samples)?.[0] || 0);
const colors = { motor: "#81aaff", output: "#65e4c2", reference: "#f6c681" };
const readings = ["motor-rpm", "output-rpm", "peak-rpm", "rated-rpm"];
const hubPage = location.protocol === "http:" && location.pathname.startsWith("/rpm/");
let snapshot = null;
let optionSignature = "";
let data = null;

function showStatus(state, message) {
  const status = get("status");
  if (status.dataset.state !== state || status.textContent !== message) {
    status.dataset.state = state;
    status.textContent = message;
  }
}

function niceStep(raw) {
  if (raw <= 0) return 1;
  const order = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 2.5, 5, 10].find((unit) => unit * order >= raw) || 10) * order;
}

function draw() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width < 100 || height < 100) return;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  paint.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  const { samples = [], ratedSpeed = 0 } = data || {};
  const axisFont = '12px "Segoe UI", sans-serif';
  paint.font = axisFont;

  let min = 0;
  let max = Math.max(1, ratedSpeed);
  let hasPoints = false;
  for (const [, motor, output] of samples) {
    for (const value of [motor, output]) {
      if (!Number.isFinite(value)) continue;
      hasPoints = true;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  const step = niceStep((max - min) / 5);
  const low = Math.floor(min / step) * step;
  const high = Math.ceil(max / step) * step;
  const formatAxis = new Intl.NumberFormat(undefined, { notation: high >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 });
  const left = Math.max(48, 12 + Math.max(paint.measureText(formatAxis.format(low)).width, paint.measureText(formatAxis.format(high)).width));
  const right = width - 16;
  const top = 27;
  const bottom = height - 48;
  const last = lastSample(samples);
  const end = chartEnd(samples);
  const start = Math.max(0, end - 30);
  const x = (value) => left + (value - start) / (end - start) * (right - left);
  const y = (value) => bottom - (value - low) / (high - low) * (bottom - top);

  function line(x1, y1, x2, y2, ink) {
    paint.strokeStyle = ink;
    paint.beginPath();
    paint.moveTo(x1, y1);
    paint.lineTo(x2, y2);
    paint.stroke();
  }

  paint.fillStyle = "#a3b5c8";
  paint.textBaseline = "middle";
  paint.textAlign = "left";
  paint.fillText("RPM", left, 10);

  paint.textAlign = "right";
  for (let i = 0; i <= Math.round((high - low) / step); i++) {
    const value = low + i * step;
    const position = y(value);
    line(left, position, right, position, Math.abs(value) < 1e-9 ? "#526782" : "#2a3a4e");
    paint.fillText(formatAxis.format(value), left - 8, position);
  }

  paint.textAlign = "center";
  const timeStep = end - start > 20 ? 5 : width < 480 ? 4 : 2;
  for (let t = Math.ceil(start / timeStep) * timeStep; t <= end; t += timeStep) {
    const position = x(t);
    line(position, top, position, bottom, "#26374a");
    paint.fillText(String(t), position, bottom + 14);
  }
  paint.fillText("Elapsed time (s)", (left + right) / 2, height - 10);

  paint.save();
  paint.beginPath();
  paint.rect(left - 3, top - 3, right - left + 6, bottom - top + 6);
  paint.clip();
  if (ratedSpeed > 0) {
    paint.setLineDash([7, 6]);
    line(left, y(ratedSpeed), right, y(ratedSpeed), colors.reference);
  }

  for (const [column, color, dash, thickness] of [
    [1, colors.motor, [], 3.25], [2, colors.output, [6, 4], 2]
  ]) {
    if (!last) break;
    paint.beginPath();
    let continues = false;
    for (const sample of samples) {
      const value = sample[column];
      if (!Number.isFinite(value)) {
        continues = false;
        continue;
      }
      if (continues) paint.lineTo(x(sample[0]), y(value));
      else paint.moveTo(x(sample[0]), y(value));
      continues = true;
    }
    paint.strokeStyle = color;
    paint.lineWidth = thickness;
    paint.lineJoin = "round";
    paint.setLineDash(dash);
    paint.stroke();
    paint.beginPath();
    if (!Number.isFinite(last[column])) continue;
    paint.arc(x(last[0]), y(last[column]), 3, 0, 2 * Math.PI);
    paint.fillStyle = color;
    paint.fill();
  }
  paint.restore();

  if (!hasPoints) {
    paint.fillStyle = "#eef5fb";
    paint.font = '600 14px "Segoe UI", sans-serif';
    paint.fillText("Waiting for calibrated encoder samples", (left + right) / 2, (top + bottom) / 2, right - left);
  }
}

const rpmFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 });
function render() {
  const last = data ? lastSample(data.samples) : undefined;
  const rating = data?.ratedSpeed || undefined;
  const values = [last?.[1], last?.[2], data?.peakSpeed, data?.difference ?? rating];
  get("rated-key").hidden = !rating;
  readings.forEach((id, i) => {
    get(id).textContent = Number.isFinite(values[i]) ? rpmFormat.format(values[i]) : "—";
  });
  get("csv").disabled = !data?.samples.length || !data.shownChannels.length;
  get("csv-all").hidden = !snapshot?.frames.length || snapshot.channels.length < 2;
  draw();
}

function channelLabel(channel, channels) {
  const hubName = (entry) => entry.hub.replace(/ #\d+$/, "");
  const base = hubName(channel);
  const needsAddress = channels.some((other) => other.hub !== channel.hub && hubName(other) === base);
  return (needsAddress ? channel.hub : base) + " · Port " + channel.port;
}

function selectChannels(channels) {
  const first = get("port-a");
  const second = get("port-b");
  const signature = JSON.stringify(channels.map((channel) => [channel.id, channelLabel(channel, channels)]));
  if (signature !== optionSignature) {
    const previousA = first.selectedOptions[0]?.textContent;
    const previousB = second.selectedOptions[0]?.textContent;
    first.replaceChildren();
    second.replaceChildren();
    function add(select, value, label) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      select.append(option);
    }
    add(second, "", "One motor only");
    if (!channels.length) add(first, "", "No configured motor ports");
    for (const channel of channels) {
      add(first, String(channel.id), channelLabel(channel, channels));
      add(second, String(channel.id), channelLabel(channel, channels));
    }
    const defaultA = !hubPage ? 1 : channels.find((channel) => channel.ticks > 0)?.id ?? channels[0]?.id;
    first.value = Array.from(first.options).find((option) => option.textContent === previousA)?.value ?? String(defaultA ?? "");
    second.value = Array.from(second.options).find((option) => option.textContent === previousB)?.value ?? "";
    first.disabled = !channels.length;
    second.disabled = channels.length < 2;
    optionSignature = signature;
  }
  if (first.value === second.value) second.value = "";
  for (const option of second.options) option.disabled = option.value !== "" && option.value === first.value;
  return [first.value, second.value].map((id) => channels.find((channel) => String(channel.id) === id));
}

function renderPorts() {
  const { channels = [], frames = [] } = snapshot || {};
  const [a, b] = selectChannels(channels);
  const signed = get("signed").checked;
  function value(frame, channel) {
    if (!channel || !Number.isFinite(frame[channel.id + 1])) return null;
    const rpm = frame[channel.id + 1];
    return signed ? rpm : Math.abs(rpm);
  }

  const samples = frames.map((frame) => [frame[0], value(frame, a), value(frame, b)]);
  const last = lastSample(samples);
  const hasA = samples.some((sample) => Number.isFinite(sample[1]));
  const difference = Number.isFinite(last?.[1]) && Number.isFinite(last?.[2])
    ? Math.abs(Math.abs(last[1]) - Math.abs(last[2])) : undefined;
  data = {
    samples,
    shownChannels: [a, b].filter(Boolean),
    ratedSpeed: !b && a?.ticks > 0 ? a.rated : 0,
    peakSpeed: hasA ? a.peak : undefined,
    difference
  };
  const labelA = a ? channelLabel(a, channels) : "Selected motor";
  const labelB = b ? channelLabel(b, channels) : "Comparison motor";
  get("motor-key").textContent = labelA;
  get("output-key").textContent = labelB;
  get("output-key").hidden = !b;
  get("comparison-reading").hidden = !b;
  get("summary").classList.toggle("single", !b);
  get("rated-key").textContent = "Rated speed (no load)";
  get("motor-label").textContent = labelA;
  get("output-label").textContent = labelB;
  get("peak-label").textContent = b ? "Peak speed · first motor" : "Peak speed";
  get("rated-label").textContent = b ? "Speed difference" : "Rated speed at 12 V, no load";
  const uncalibrated = [a, b].filter((channel) => channel && channel.ticks <= 0);
  get("port-note").textContent = uncalibrated.length
    ? "Calibration needed for " + uncalibrated.map((channel) => channelLabel(channel, channels)).join(", ") + ". Check the FTC motor type or Java calibration."
    : channels.length + " available encoder ports.";
  render();
}

function simulatedPorts() {
  const channels = Array.from({ length: 8 }, (_, id) => ({
    id, hub: id < 4 ? "Control Hub #173" : "Expansion Hub #2", port: id % 4,
    ticks: 537.7, rated: 312, peak: 0
  }));
  const frames = [];
  for (let i = 0; i <= 210; i++) {
    const time = i / 10;
    const frame = channels.map((channel) => {
      const sign = channel.id % 2 === 0 ? -1 : 1;
      const ramp = Math.min(1, Math.max(0, (time - 1) / (3 + channel.id / 6)));
      const change = time > 10 ? 12 * Math.sin((time - 10) / 1.4) : 0;
      const rpm = ramp * (262 - channel.id * 4 + change + 2 * Math.sin(i / 2 + channel.id));
      channel.peak = Math.max(channel.peak, rpm);
      return sign * rpm;
    });
    frames.push([time, ...frame]);
  }
  return { channels, frames, active: false };
}

async function updateLive() {
  const request = new AbortController();
  const timeout = setTimeout(() => request.abort(), 2500);
  try {
    const response = await fetch("data.json", { cache: "no-store", signal: request.signal });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const result = await response.json();
    if (
      typeof result.active !== "boolean" ||
      !Array.isArray(result.channels) ||
      !result.channels.every((channel, index) =>
        channel.id === index && Number.isInteger(channel.port) && typeof channel.hub === "string" &&
        [channel.ticks, channel.rated, channel.peak].every((n) => Number.isFinite(n) && n >= 0)) ||
      !Array.isArray(result.frames) ||
      !result.frames.every((frame) => Array.isArray(frame) && frame.length === result.channels.length + 1 &&
        Number.isFinite(frame[0]) && frame.slice(1).every((rpm) => rpm === null || Number.isFinite(rpm)))
    ) throw new Error("Unexpected telemetry");

    snapshot = result;
    if (!result.channels.length) showStatus("idle", "Initialize Drivetrain RPM or a TeleOp with encoder logging");
    else if (result.active) showStatus("live", "Live · recording " + result.channels.length + " encoder ports");
    else if (result.frames.length) showStatus("idle", "Run ended · showing recorded samples");
    else showStatus("idle", "Ports ready · start the OpMode");
    renderPorts();
  } catch {
    showStatus("idle", snapshot?.frames.length ? "Connection lost · showing last samples" : "Waiting for Control Hub telemetry");
  } finally {
    clearTimeout(timeout);
    setTimeout(updateLive, 300);
  }
}

for (const id of ["port-a", "port-b", "signed"]) get(id).addEventListener("change", renderPorts);

function downloadRows(rows, name) {
  const url = URL.createObjectURL(new Blob([rows.join("\r\n") + "\r\n"], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadCsv(channels, samples, scope) {
  const columns = channels.map((channel) => {
    const label = channelLabel(channel, snapshot.channels).replace(" · ", " ");
    return '"' + label.replaceAll('"', '""') + ' (RPM)"';
  });
  const heading = ["Time (s)", ...columns].join(",");
  const rows = samples.map(([time, ...rpm]) => {
    const values = rpm.slice(0, columns.length).map((value) => Number.isFinite(value) ? value.toFixed(1) : "");
    return [time.toFixed(2), ...values].join(",");
  });
  const source = hubPage ? "live" : "demo";
  downloadRows([heading, ...rows], "rpm-" + scope + "-" + source + ".csv");
}

get("csv").addEventListener("click", () => {
  if (!data?.samples.length || !data.shownChannels.length) return;
  const start = chartEnd(data.samples) - 30;
  downloadCsv(data.shownChannels, data.samples.filter((sample) => sample[0] >= start), "graph");
});

get("csv-all").addEventListener("click", () => {
  if (!snapshot?.frames.length) return;
  downloadCsv(snapshot.channels, snapshot.frames, "all-ports");
});

if ("ResizeObserver" in window) new ResizeObserver(draw).observe(canvas);
else window.addEventListener("resize", draw);
if (hubPage) {
  showStatus("idle", "Connecting to the Control Hub");
  renderPorts();
  updateLive();
} else {
  showStatus("demo", "Demo · eight simulated encoder ports");
  snapshot = simulatedPorts();
  renderPorts();
}
