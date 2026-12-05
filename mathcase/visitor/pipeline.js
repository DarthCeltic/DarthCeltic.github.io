"use strict";

// A tiny browser-side companion to the MCP pipeline. It deliberately supports
// the same conservative arithmetic language and never sends claim text over
// the network. General language stays a teaching/review step.
window.MathCasePipeline = (() => {
  const equality = /^\s*(?:what\s+is|show\s+that|prove\s+that|check\s+whether)?\s*(.*?)\s*(?:=|equals|is\s+equal\s+to)\s*(.*?)\s*[.!?]?\s*$/iu;
  const expressionQuestion = /^\s*(?:what\s+is|calculate|compute|evaluate)\s+([0-9\s()+*^]+)\s*[?!.]?\s*$/iu;

  function tokens(text) {
    const compact = text.replace(/\s+/gu, "");
    if (!compact || compact.length > 240 || !/^[0-9()+*^]+$/u.test(compact)) return null;
    const result = [];
    let index = 0;
    while (index < compact.length) {
      const digit = compact.slice(index).match(/^\d+/u);
      if (digit) { result.push(digit[0]); index += digit[0].length; continue; }
      result.push(compact[index++]);
    }
    return result;
  }

  function parseArithmetic(text) {
    const values = tokens(text);
    if (!values) return null;
    let index = 0;
    const peek = () => values[index];
    const primary = () => {
      if (peek() === "(") {
        index++;
        const value = additive();
        if (peek() !== ")") throw new Error("paren");
        index++;
        return value;
      }
      if (!/^\d+$/u.test(peek() || "")) throw new Error("number");
      const value = BigInt(values[index++]);
      if (value > 10n ** 100n) throw new Error("number-limit");
      return value;
    };
    const power = () => {
      const left = primary();
      if (peek() !== "^") return left;
      index++;
      const exponent = power();
      if (exponent > 100n || (left !== 0n && left !== 1n && String(left).length * Number(exponent || 1n) > 100)) throw new Error("power-limit");
      const value = left ** exponent;
      if (value > 10n ** 100n) throw new Error("result-limit");
      return value;
    };
    const multiplicative = () => {
      let value = power();
      while (peek() === "*") { index++; value *= power(); if (value > 10n ** 100n) throw new Error("result-limit"); }
      return value;
    };
    function additive() {
      let value = multiplicative();
      while (peek() === "+") { index++; value += multiplicative(); if (value > 10n ** 100n) throw new Error("result-limit"); }
      return value;
    }
    try {
      const value = additive();
      if (index !== values.length) return null;
      return { value, compact: values.join("") };
    } catch { return null; }
  }

  async function digest(text) {
    const bytes = new TextEncoder().encode(text);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  const LEAN_GUIDE = "-- How to read Lean's answer:\n"
    + "--   1. Wait until the editor finishes loading (the first load of Mathlib can take a minute).\n"
    + "--   2. In the panel beside or below the code, open \"All Messages\".\n"
    + "--   3. It worked if nothing is underlined in red and one message lists the axioms it\n"
    + "--      depends on (such as propext, Classical.choice, Quot.sound) with no sorryAx.\n"
    + "--      A red underline or an \"error\" message means Lean rejected the statement.\n\n";

  const AI_GUIDANCE = {
    role: "Helper for the person, not a judge",
    mustPreserve: ["the original wording", "every number and unit", "the stated assumptions"],
    mayDo: ["explain each step", "ask about missing information", "propose an exact Lean statement for review"],
    mustNotDo: ["invent missing numbers", "change the question", "call an answer verified without a Lean receipt"]
  };

  // Topic labels describe the wording. They do not evaluate the claim.
  function topicFromClaim(claim) {
    if (/\b(?:integral|module) lattices?\b|\blattice[- ]based\b/iu.test(claim)) {
      return { problemCategory: "Lattice mathematics", problemSubcategory: "lattice family, parameters, and hypotheses" };
    }
    if (/\briemann (?:zeta|hypothesis)\b/iu.test(claim)) {
      return { problemCategory: "Number theory", problemSubcategory: "analytic functions and their zeros" };
    }
    const sides = equality.exec(claim);
    if (expressionQuestion.test(claim) || (sides && tokens(sides[1]) && tokens(sides[2]))) {
      return { problemCategory: "Arithmetic", problemSubcategory: "whole numbers" };
    }
    if (/\b(?:primes?|divides|divisors?|integers?|numbers?)\b/iu.test(claim)) {
      return { problemCategory: "Number theory", problemSubcategory: "definitions and divisibility" };
    }
    if (/\b(?:triangles?|angles?|circles?|distances?|geometry)\b/iu.test(claim)) {
      return { problemCategory: "Geometry", problemSubcategory: "diagram, quantities, and invariants" };
    }
    if (/\b(?:probability|chance|random|expected)\b/iu.test(claim)) {
      return { problemCategory: "Probability", problemSubcategory: "sample space and event" };
    }
    if (/\b(?:graphs?|vertex|vertices|edges?|colorings?|paths?)\b/iu.test(claim)) {
      return { problemCategory: "Discrete mathematics", problemSubcategory: "objects, constraints, and finite search" };
    }
    if (/\b(?:derivatives?|integrals?|limits?|continuous)\b/iu.test(claim)) {
      return { problemCategory: "Calculus", problemSubcategory: "domain, hypotheses, and quantified conclusion" };
    }
    return {};
  }

  function review(claim) {
    const quantities = extractQuantities(claim);
    const found = Array.from(claim.matchAll(/\d+(?:\.\d+)?/gu), (match) => {
      const measured = quantities.find((q) => q.index === match.index);
      return measured ? describeQuantity(measured) : match[0];
    });
    return {
      schema: "mathcase-plain-pipeline-v1",
      claim,
      ...topicFromClaim(claim),
      status: "NEEDS_FORMALIZATION_REVIEW",
      deterministicVerdict: "NOT_INTERPRETED",
      formalTarget: "",
      leanSource: "",
      teaching: "I could not turn this into one exact statement yet. Name the objects, the assumptions, and the exact conclusion you want, and MathCase can propose a Lean statement for review.",
      breakdown: [
        found.length ? "Numbers I found: " + found.join("; ") + "." : "Describe what you know and what you want to find.",
        "Next: say what each number measures and what you want to know.",
        "Then: write the conclusion as one exact sentence, such as an equation or an inequality."
      ],
      questions: ["What are the variables and domains?", "Which assumptions matter?", "What exact statement should Lean check?"],
      answer: { headline: "Needs your interpretation", rows: [...(found.length ? [["Numbers found", found.join("; ")]] : []), ["Next step", "Describe an example or write the exact statement you want to check."]] },
      aiGuidance: AI_GUIDANCE,
      events: [{ type: "intake", claim }]
    };
  }

  // ---- Exact rationals for word problems -------------------------------
  const gcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
  const rat = (n, d = 1n) => { if (d === 0n) throw new Error("division by zero"); if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; return { n: n / g, d: d / g }; };
  const add = (x, y) => rat(x.n * y.d + y.n * x.d, x.d * y.d);
  const sub = (x, y) => rat(x.n * y.d - y.n * x.d, x.d * y.d);
  const mul = (x, y) => rat(x.n * y.n, x.d * y.d);
  const div = (x, y) => rat(x.n * y.d, x.d * y.n);
  const positive = (x) => x.n > 0n;
  function parseDecimal(text) {
    const [whole, fraction = ""] = text.split(".");
    if (whole.length + fraction.length > 18) throw new Error("number too long");
    return rat(BigInt(whole + fraction), 10n ** BigInt(fraction.length));
  }
  function exactDecimal(x) {
    // A fraction whose denominator has only the factors 2 and 5 ends as a decimal.
    let d = x.d; let places = 0n;
    while (d % 2n === 0n || d % 5n === 0n) { d = d % 2n === 0n ? d / 2n : d / 5n; places += 1n; }
    if (d !== 1n || places > 12n) return null;
    const scaled = (x.n * 10n ** places) / x.d;
    const negative = scaled < 0n;
    const digits = (negative ? -scaled : scaled).toString().padStart(Number(places) + 1, "0");
    const whole = digits.slice(0, digits.length - Number(places));
    const fraction = digits.slice(digits.length - Number(places)).replace(/0+$/u, "");
    return (negative ? "-" : "") + whole + (fraction ? "." + fraction : "");
  }
  function show(x) {
    if (x.d === 1n) return String(x.n);
    const decimal = exactDecimal(x);
    if (decimal) return decimal;
    const approx = Number(x.n) / Number(x.d);
    const rounded = Math.round(approx * 1000) / 1000;
    return `${x.n}/${x.d} (about ${rounded})`;
  }
  const leanNumber = (x) => (x.d === 1n ? String(x.n) : `(${x.n} / ${x.d})`);

  // ---- Quantities with units -------------------------------------------
  const UNIT_PATTERN = /(\d+(?:\.\d+)?)\s*(km\/h|km\/hr|kmh|kph|kilomet(?:er|re)s?\s+per\s+hour|mph|miles?\s+per\s+hour|m\/s|met(?:er|re)s?\s+per\s+second|kilomet(?:er|re)s?|km|miles?|mi|met(?:er|re)s?|m|hours?|hrs?|h|minutes?|mins?|degrees?|°)(?![a-z])/giu;
  const UNIT_KIND = [
    [/^(km\/h|km\/hr|kmh|kph|kilomet(er|re)s? per hour)$/u, "speed", "km/h"],
    [/^(mph|miles? per hour)$/u, "speed", "mph"],
    [/^(m\/s|met(er|re)s? per second)$/u, "speed", "m/s"],
    [/^(km|kilomet(er|re)s?)$/u, "distance", "km"],
    [/^(mi|miles?)$/u, "distance", "mi"],
    [/^(m|met(er|re)s?)$/u, "distance", "m"],
    [/^(h|hrs?|hours?)$/u, "time", "h"],
    [/^(mins?|minutes?)$/u, "time", "min"],
    [/^(°|degrees?)$/u, "angle", "°"]
  ];
  function extractQuantities(text) {
    const result = [];
    for (const match of String(text).matchAll(UNIT_PATTERN)) {
      const unitText = match[2].toLowerCase().replace(/\s+/gu, " ");
      const kind = UNIT_KIND.find(([pattern]) => pattern.test(unitText));
      if (!kind) continue;
      try {
        result.push({ value: parseDecimal(match[1]), raw: match[1], kind: kind[1], unit: kind[2], index: match.index });
      } catch { /* An oversized number stays in the text for review. */ }
    }
    return result;
  }
  const KIND_NAME = { speed: "a speed", distance: "a distance", time: "a time", angle: "an angle" };
  const describeQuantity = (q) => `${q.raw}${q.unit === "°" ? "" : " "}${q.unit} (${KIND_NAME[q.kind]})`;
  const SPEED_DISTANCE = { "km/h": "km", mph: "mi", "m/s": "m" };
  const TIME_UNIT = { "km/h": "hours", mph: "hours", "m/s": "seconds" };

  function travelerNames(text) {
    const names = [];
    const pattern = /\b(train|car|bus|truck|cyclist|bike|runner|walker|plane|ship|boat)\s+([A-Z0-9])\b/giu;
    for (const match of text.matchAll(pattern)) {
      const name = `${match[1].toLowerCase()} ${match[2].toUpperCase()}`;
      if (!names.includes(name)) names.push(name);
    }
    return names;
  }

  // ---- Crossing routes ---------------------------------------------------
  const MILE_KM = rat(1609344n, 1000000n); // exact by definition
  const SPEED_TO_KMH = { "km/h": rat(1n), mph: MILE_KM, "m/s": rat(18n, 5n) };
  const DISTANCE_TO_KM = { km: rat(1n), mi: MILE_KM, m: rat(1n, 1000n) };
  const CROSSING_WORDS = /\b(intersect\w*|cross(?:es|ing)?|junction)\b/iu;
  const MIDPOINT_WORDS = /\b(mid-?point|half-?way|middle)\b/iu;

  function travelerMentions(text) {
    const mentions = [];
    const pattern = /\b(train|car|bus|truck|cyclist|bike|runner|walker|plane|ship|boat)\s+([A-Z0-9])\b/giu;
    for (const match of text.matchAll(pattern)) {
      // "the route of train A" refers to train A without making it the subject.
      const before = text.slice(Math.max(0, match.index - 12), match.index).toLowerCase();
      const object = /\b(of|with|than|past|to|toward|towards|behind|from)\s+(the\s+)?$/u.test(before);
      mentions.push({ name: `${match[1].toLowerCase()} ${match[2].toUpperCase()}`, index: match.index, object });
    }
    return mentions;
  }

  // Attach each quantity to the traveler named most recently before it.
  function quantitiesByTraveler(text, quantities) {
    const mentions = travelerMentions(text);
    const owners = new Map();
    for (const q of quantities) {
      const owner = mentions.filter((m) => m.index < q.index && !m.object).pop();
      if (!owner) continue;
      if (!owners.has(owner.name)) owners.set(owner.name, []);
      owners.get(owner.name).push(q);
    }
    return owners;
  }

  const hoursAndMinutes = (hours) => {
    const total = Math.round(hours * 60);
    const h = Math.floor(total / 60);
    const m = total % 60;
    return h ? `${h} h ${m} min` : `${m} min`;
  };
  const km = (x) => `${Math.round(x * 100) / 100} km`;

  function crossingRoutes(text, quantities, base) {
    if (!CROSSING_WORDS.test(text)) return null;
    const owners = quantitiesByTraveler(text, quantities);
    const travelers = [...owners.entries()]
      .map(([name, list]) => ({
        name,
        speeds: list.filter((q) => q.kind === "speed"),
        lengths: list.filter((q) => q.kind === "distance")
      }))
      .filter((t) => t.speeds.length === 1 && t.lengths.length === 1);
    if (travelers.length !== 2 || !MIDPOINT_WORDS.test(text)) return null;
    const angle = quantities.find((q) => q.kind === "angle");
    const [A, B] = travelers;
    const leg = (t) => {
      const speedKmh = mul(t.speeds[0].value, SPEED_TO_KMH[t.speeds[0].unit]);
      const routeKm = mul(t.lengths[0].value, DISTANCE_TO_KM[t.lengths[0].unit]);
      const toCrossing = div(routeKm, rat(2n));
      return { ...t, speedKmh, routeKm, toCrossing, arrival: div(toCrossing, speedKmh) };
    };
    const a = leg(A);
    const b = leg(B);
    const value = (x) => Number(x.n) / Number(x.d);
    const cap = (s) => s[0].toUpperCase() + s.slice(1);
    const converted = [a, b].filter((t) => t.speeds[0].unit !== "km/h")
      .map((t) => `${t.speeds[0].raw} ${t.speeds[0].unit} = ${Math.round(value(t.speedKmh) * 1000) / 1000} km/h`);
    const comparison = a.arrival.n * b.arrival.d - b.arrival.n * a.arrival.d;
    const lhs = (t) => `(${leanNumber(t.toCrossing)} : ℚ) / (${leanNumber(t.speeds[0].value)} * ${leanNumber(SPEED_TO_KMH[t.speeds[0].unit])})`;
    const rhs = (t) => `${leanNumber(t.toCrossing)} / (${leanNumber(t.speeds[0].value)} * ${leanNumber(SPEED_TO_KMH[t.speeds[0].unit])})`;
    let target;
    let verdictText;
    let answer;
    let rows;
    if (comparison === 0n) {
      target = `${lhs(a)} = ${rhs(b)}`;
      verdictText = "They collide at the crossing.";
      answer = `Both reach town I after ${show(a.arrival)} hours (${hoursAndMinutes(value(a.arrival))}), so they collide there: ${cap(a.name)} has gone ${show(a.toCrossing)} km and ${b.name} ${show(b.toCrossing)} km.`;
      rows = [
        ["Collision", "Yes, at town I"],
        ["When", `${hoursAndMinutes(value(a.arrival))} after they leave`],
        [`${cap(a.name)} travels`, `${show(a.toCrossing)} km`],
        [`${cap(b.name)} travels`, `${show(b.toCrossing)} km`]
      ];
    } else {
      const [first, second] = comparison < 0n ? [a, b] : [b, a];
      target = `${lhs(first)} < ${rhs(second)}`;
      const gapHours = value(second.arrival) - value(first.arrival);
      const secondLeft = value(second.toCrossing) - value(second.speedKmh) * value(first.arrival);
      verdictText = "They do not collide if they leave at the same time.";
      answer = `${cap(first.name)} reaches town I after about ${hoursAndMinutes(value(first.arrival))}; ${second.name} needs about ${hoursAndMinutes(value(second.arrival))}. So ${first.name} passes the crossing about ${hoursAndMinutes(gapHours)} before ${second.name} arrives, when ${second.name} is still about ${km(secondLeft)} short of town I. They would collide only if ${first.name} left about ${hoursAndMinutes(gapHours)} later.`;
      rows = [
        ["Collision", "No, not if they leave at the same time"],
        [`${cap(first.name)} reaches town I`, `after about ${hoursAndMinutes(value(first.arrival))} (${show(first.toCrossing)} km)`],
        [`${cap(second.name)} reaches town I`, `after about ${hoursAndMinutes(value(second.arrival))} (${show(second.toCrossing)} km)`],
        ["Who passes first", `${cap(first.name)}, about ${hoursAndMinutes(gapHours)} earlier`],
        [`Where ${second.name} is then`, `about ${km(secondLeft)} short of town I`],
        ["A collision would need", `${first.name} to leave about ${hoursAndMinutes(gapHours)} later`]
      ];
    }
    let closest = "";
    if (angle) {
      // Signed distances to the crossing; separation by the law of cosines.
      const c = Math.cos((value(angle.value) * Math.PI) / 180);
      const p0 = value(a.toCrossing); const pv = value(a.speedKmh);
      const q0 = value(b.toCrossing); const qv = value(b.speedKmh);
      const A2 = pv * pv + qv * qv - 2 * c * pv * qv;
      const B1 = -2 * p0 * pv - 2 * q0 * qv + 2 * c * (p0 * qv + q0 * pv);
      const C0 = p0 * p0 + q0 * q0 - 2 * c * p0 * q0;
      const tStar = Math.max(0, -B1 / (2 * A2));
      const sep = Math.sqrt(Math.max(0, A2 * tStar * tStar + B1 * tStar + C0));
      closest = `Using the ${angle.raw}° angle between the routes (the law of cosines), the trains are closest after about ${hoursAndMinutes(tStar)}, about ${km(sep)} apart. This uses cos ${angle.raw}°, so it is approximate.`;
      rows.push(["Closest approach", `about ${km(sep)}, after about ${hoursAndMinutes(tStar)} (approximate, uses cos ${angle.raw}°)`]);
    }
    const source = `import Mathlib\n\n${LEAN_GUIDE}-- ${a.name}: ${a.speeds[0].raw} ${a.speeds[0].unit}, route ${a.lengths[0].raw} ${a.lengths[0].unit}; ${b.name}: ${b.speeds[0].raw} ${b.speeds[0].unit}, route ${b.lengths[0].raw} ${b.lengths[0].unit}.\n-- Town I is the midpoint of each route; 1 mile = 1.609344 km exactly.\n-- Each side is a train's time in hours to reach town I.\ntheorem mathcase_pipeline_claim : ${target} := by\n  norm_num\n`;
    return {
      ...base,
      problemSubcategory: "rate, distance, time · crossing routes",
      answer: { headline: verdictText, rows },
      status: "READY_FOR_LEAN_CHECK",
      deterministicVerdict: "DETERMINISTIC_SOLVED",
      formalTarget: target,
      leanSource: source,
      teaching: `${verdictText} I read the routes as crossing at town I, the midpoint of each, with both trains leaving at the same time at constant speed. ${answer} ${closest} The arrival-time comparison is exact; the Lean candidate checks it.`.replace(/\s+/gu, " ").trim(),
      breakdown: [
        `${cap(a.name)}: ${a.speeds[0].raw} ${a.speeds[0].unit}, route ${a.lengths[0].raw} ${a.lengths[0].unit}. ${cap(b.name)}: ${b.speeds[0].raw} ${b.speeds[0].unit}, route ${b.lengths[0].raw} ${b.lengths[0].unit}.`,
        ...(converted.length ? [`Same units: 1 mile = 1.609344 km exactly, so ${converted.join(" and ")}.`] : []),
        `Distance to town I (the midpoint): ${a.name} ${show(a.toCrossing)} km; ${b.name} ${show(b.toCrossing)} km.`,
        `Time to town I = distance ÷ speed: ${a.name} ≈ ${Math.round(value(a.arrival) * 1000) / 1000} h; ${b.name} ≈ ${Math.round(value(b.arrival) * 1000) / 1000} h.`,
        `A collision needs both at town I at the same moment. ${verdictText}`,
        ...(closest ? [closest] : [])
      ],
      questions: [
        "Do both trains leave at the same time?",
        "Is town I the midpoint of both routes, or only of one?",
        ...(angle ? [`Is ${angle.raw}° the angle between the two routes where they cross?`] : [])
      ]
    };
  }

  // ---- Motion: rate x time = distance ----------------------------------
  const MOTION_WORDS = /\b(train|car|bus|truck|cyclist|runner|walker|plane|ship|boat|travel(?:s|ing|led|ed)?|speed|velocity|km\/h|mph|meet|meets|collide|collision|crash|towards?|approach|catch(?:es)?\s+up|overtake)\b/iu;
  const SAME_DIRECTION = /\b(same\s+direction|catch(?:es|ing)?\s+up|overtake|overtakes|behind|ahead\s+of)\b/iu;
  const STAGGERED_START = /\b(later|earlier|head\s+start|after\s+\d|before\s+\d|leaves?\s+at|departs?\s+at|o'clock|\d{1,2}:\d{2})\b/iu;

  function motion(text) {
    if (!MOTION_WORDS.test(text)) return null;
    const quantities = extractQuantities(text);
    const speeds = quantities.filter((q) => q.kind === "speed");
    const distances = quantities.filter((q) => q.kind === "distance");
    const angles = quantities.filter((q) => q.kind === "angle");
    const names = travelerNames(text);
    const pairMentioned = names.length >= 2 || /\b(two|both|another|each other|one another|apart|overtakes?|catches up|collide|collision|meet|meets)\b/iu.test(text);
    if (!pairMentioned) {
      const state = review(text);
      state.problemCategory = "Motion";
      state.problemSubcategory = "distance, time and average speed";
      const trip = /^(?:a|the)\s+(?:train|car|bus|truck|cyclist|runner|walker|plane|ship|boat)\s+(?:travels?|traveled|travelled|covers?|covered|goes|went|drove|drives)\s+\d+(?:\.\d+)?\s+(?:miles?|mi|kilometers?|kilometres?|km|meters?|metres?|m)\s+in\s+\d+(?:\.\d+)?\s+(?:hours?|hrs?|h|minutes?|mins?)\s*[.,?!]?\s*(?:(?:what(?:'s| is| was)\s+(?:its|the)\s+(?:average\s+)?speed|how fast (?:does it travel|is it (?:going|travelling|traveling)))\s*[?.!]?)?$/iu.test(text);
      const duration = quantities.find((q) => q.kind === "time");
      if (trip && quantities.length === 2 && distances.length === 1 && duration && positive(duration.value)) {
        const distance = distances[0];
        const hours = duration.unit === "min" ? div(duration.value, rat(60n)) : duration.value;
        const unit = distance.unit === "mi" ? "mph" : distance.unit + "/h";
        const speed = show(div(distance.value, hours)) + " " + unit;
        state.status = "EXACT_ARITHMETIC_RESULT";
        state.deterministicVerdict = "AVERAGE_SPEED_CALCULATED";
        state.answer = { headline: "Average speed: " + speed, rows: [["Distance", describeQuantity(distance)], ["Time", describeQuantity(duration)]] };
        state.breakdown = ["Average speed is the total distance divided by the elapsed time.", show(distance.value) + " " + distance.unit + " ÷ " + show(hours) + " h = " + speed + "."];
        state.questions = [];
        state.teaching = state.breakdown.join(" ");
      } else {
        state.answer.headline = "What would you like to find about the trip?";
        state.teaching = "For average speed, give the total distance and elapsed time.";
      }
      return state;
    }
    const first = names[0] || "the first traveler";
    const second = names[1] || "the second traveler";
    const found = quantities.map(describeQuantity);
    const missing = [];
    if (speeds.length < 2) missing.push(`${speeds.length === 1 ? "the other traveler's" : "each traveler's"} speed`);
    if (speeds.length > 2) missing.push("which two speeds belong to the two travelers (I found more than two)");
    if (distances.length === 0) missing.push("the distance between the two starting points");
    if (distances.length > 1) missing.push("which distance separates the starting points (I found more than one)");
    const units = new Set(speeds.map((q) => q.unit));
    if (units.size > 1) missing.push("one unit for both speeds (they are given in different units)");
    const speedUnit = speeds[0]?.unit;
    if (speedUnit && distances.length === 1 && distances[0].unit !== SPEED_DISTANCE[speedUnit]) {
      missing.push(`the distance in ${SPEED_DISTANCE[speedUnit]} to match the speeds in ${speedUnit}`);
    }
    if (STAGGERED_START.test(text)) missing.push("each start time, since the travelers may not leave together");
    const sameDirection = SAME_DIRECTION.test(text);

    const base = {
      schema: "mathcase-plain-pipeline-v1",
      claim: text,
      problemCategory: "Motion",
      problemSubcategory: sameDirection ? "rate, distance, time · one catches up" : "rate, distance, time · two travelers",
      aiGuidance: AI_GUIDANCE,
      events: [{ type: "intake", claim: text }]
    };

    const crossing = crossingRoutes(text, quantities, base);
    if (crossing) return crossing;
    if (CROSSING_WORDS.test(text) && distances.length === 2) {
      const index = missing.indexOf("which distance separates the starting points (I found more than one)");
      if (index >= 0) missing[index] = "where each route meets the crossing (for example, its midpoint), so I can tell how far each train is from it";
    }

    if (missing.length || angles.length) {
      const notes = [];
      if (angles.length) {
        notes.push(`The ${angles.map((q) => q.raw + "°").join(", ")} angle suggests two routes that cross rather than one straight track. On crossing routes, the trains only collide if both reach the crossing at the same moment, so I need each train's distance to the crossing and its speed.`);
      }
      return {
        ...base,
        status: "NEEDS_FORMALIZATION_REVIEW",
        deterministicVerdict: "NEEDS_MORE_INFORMATION",
        answer: { headline: "Not enough information yet", rows: [["Found", found.length ? found.join("; ") : "no numbers with units"], ["Still needed", missing.length ? missing.join("; ") : "each train's distance to the crossing and its speed"]] },
        formalTarget: "",
        leanSource: "",
        teaching: `This is a motion problem: distance = speed × time. ${found.length ? "I found " + found.join("; ") + "." : "I found no numbers with units."} ${missing.length ? "To answer it exactly I still need " + missing.join("; ") + "." : ""} ${notes.join(" ")}`.replace(/\s+/gu, " ").trim(),
        breakdown: [
          found.length ? "Given: " + found.join("; ") + "." : "Given: no numbers with units yet.",
          ...(missing.length ? ["Missing: " + missing.join("; ") + "."] : []),
          ...notes,
          `Template you can fill in: "${first[0].toUpperCase() + first.slice(1)} and ${second} start at the same time, ___ ${speedUnit ? SPEED_DISTANCE[speedUnit] : "km"} apart on one straight track, and travel toward each other at ___ and ___ ${speedUnit || "km/h"}. Where and when do they meet?"`,
          "Once the blanks are filled, start the pipeline again and MathCase will solve it exactly and propose a Lean check."
        ],
        questions: [
          "Do both travelers start at the same time?",
          "Do they move toward each other on one straight track, or along two routes that cross?",
          "What is each traveler's speed, and the distance between their starting points?"
        ]
      };
    }

    const v1 = speeds[0].value;
    const v2 = speeds[1].value;
    const gap = distances[0].value;
    const firstFaster = v1.n * v2.d >= v2.n * v1.d;
    const fast = firstFaster ? v1 : v2;
    const slow = firstFaster ? v2 : v1;
    const closing = sameDirection ? sub(fast, slow) : add(v1, v2);
    if (!positive(closing)) {
      return { ...review(text), ...base, status: "NEEDS_FORMALIZATION_REVIEW", deterministicVerdict: "NO_SOLUTION",
        answer: { headline: "They never meet", rows: [["Why", "Same speed in the same direction, so the gap never closes"]] },
        teaching: "Both travelers move at the same speed in the same direction, so the gap never closes and they never meet." };
    }
    const time = div(gap, closing);
    const d1 = mul(v1, time);
    const d2 = mul(v2, time);
    const unit = speedUnit;
    const distanceUnit = SPEED_DISTANCE[unit];
    const timeUnit = TIME_UNIT[unit];
    const target = sameDirection
      ? `(${leanNumber(fast)} : ℚ) * ${leanNumber(time)} - ${leanNumber(slow)} * ${leanNumber(time)} = ${leanNumber(gap)}`
      : `(${leanNumber(v1)} : ℚ) * ${leanNumber(time)} + ${leanNumber(v2)} * ${leanNumber(time)} = ${leanNumber(gap)}`;
    const source = `import Mathlib\n\n${LEAN_GUIDE}-- ${first} at ${speeds[0].raw} ${unit}, ${second} at ${speeds[1].raw} ${unit}, ${distances[0].raw} ${distanceUnit} apart.\n-- Meeting time: ${show(time)} ${timeUnit}.\ntheorem mathcase_pipeline_claim : ${target} := by\n  norm_num\n`;
    const explanation = sameDirection
      ? `I read this as ${first} and ${second} starting together, ${distances[0].raw} ${distanceUnit} apart, moving the same way at ${speeds[0].raw} and ${speeds[1].raw} ${unit}. The faster one gains ${show(closing)} ${unit}, so it closes the gap after ${show(time)} ${timeUnit}. By then ${first} has gone ${show(d1)} ${distanceUnit} and ${second} ${show(d2)} ${distanceUnit}.`
      : `I read this as ${first} and ${second} starting at the same time from the two ends of a ${distances[0].raw} ${distanceUnit} straight route and moving toward each other at ${speeds[0].raw} and ${speeds[1].raw} ${unit}. The gap closes at ${show(closing)} ${unit}, so they meet after ${show(time)} ${timeUnit}. ${first[0].toUpperCase() + first.slice(1)} has gone ${show(d1)} ${distanceUnit} and ${second} ${show(d2)} ${distanceUnit}, so they meet ${show(d1)} ${distanceUnit} from ${first}'s start.`;
    const hours = timeUnit === "hours" ? ` (${hoursAndMinutes(Number(time.n) / Number(time.d))})` : "";
    const state = {
      ...base,
      answer: sameDirection
        ? { headline: `The faster one catches up after ${show(time)} ${timeUnit}${hours}`, rows: [[`${first[0].toUpperCase() + first.slice(1)} travels`, `${show(d1)} ${distanceUnit}`], [`${second[0].toUpperCase() + second.slice(1)} travels`, `${show(d2)} ${distanceUnit}`]] }
        : { headline: `They meet after ${show(time)} ${timeUnit}${hours}`, rows: [[`${first[0].toUpperCase() + first.slice(1)} travels`, `${show(d1)} ${distanceUnit}`], [`${second[0].toUpperCase() + second.slice(1)} travels`, `${show(d2)} ${distanceUnit}`], ["Meeting point", `${show(d1)} ${distanceUnit} from ${first}'s start`]] },
      status: "READY_FOR_LEAN_CHECK",
      deterministicVerdict: "DETERMINISTIC_SOLVED",
      formalTarget: target,
      leanSource: source,
      teaching: explanation + " This is exact arithmetic, not yet a Lean kernel receipt; the Lean candidate below checks it.",
      breakdown: [
        `Given: ${found.join("; ")}.`,
        sameDirection ? "Assumption: both start together and move the same way at constant speeds." : "Assumption: both start together at opposite ends of one straight track and move toward each other at constant speeds.",
        `${sameDirection ? "Gaining" : "Closing"} speed: ${sameDirection ? "difference" : "sum"} of the speeds = ${show(closing)} ${unit}.`,
        `Time: distance ÷ ${sameDirection ? "gaining" : "closing"} speed = ${distances[0].raw} ÷ ${show(closing)} = ${show(time)} ${timeUnit}.`,
        `Distances: ${first} = ${speeds[0].raw} × ${show(time)} = ${show(d1)} ${distanceUnit}; ${second} = ${speeds[1].raw} × ${show(time)} = ${show(d2)} ${distanceUnit}.`,
        sameDirection ? `Check: ${show(mul(fast, time))} − ${show(mul(slow, time))} = ${distances[0].raw} ${distanceUnit}, the starting gap.` : `Check: ${show(d1)} + ${show(d2)} = ${distances[0].raw} ${distanceUnit}, the whole route.`
      ],
      questions: [
        "Do both travelers start at the same time and keep constant speeds?",
        sameDirection ? "Is the faster one behind the slower one at the start?" : "Do they travel toward each other on one straight track?",
        "Run the Lean candidate to turn this arithmetic check into a kernel receipt."
      ]
    };
    return state;
  }

  async function numberQuestion(text) {
    const state = review(text);
    const prime = /^is\s+(\d{1,10})\s+(?:a\s+)?prime(?:\s+number)?\s*[?.!]?$/iu.exec(text);
    const primeLesson = /^(?:every prime that divides n(?:²|\^2) divides n|if (?:a )?prime p divides n(?:²|\^2),? (?:then )?p divides n|p (?:prime|is prime),?\s*p\s*[|∣]\s*n(?:²|\^2)\s*(?:→|->)\s*p\s*[|∣]\s*n)[.!]?$/iu.test(text);
    const fraction = /^(?:is\s+)?4\s*\/\s*(\d+)\s*(?:=|(?:is\s+)?equal\s+to|equals)\s*1\s*\/\s*(\d+)\s*\+\s*1\s*\/\s*(\d+)\s*\+\s*1\s*\/\s*(\d+)\s*[?.!]?$/iu.exec(text);
    if (!prime && !primeLesson && !fraction) return null;
    state.problemCategory = "Number theory";
    state.questions = [];
    state.breakdown = [];
    if (primeLesson) {
      state.status = "WORKED_EXAMPLE_AVAILABLE";
      state.deterministicVerdict = "WORKED_EXAMPLE_IDENTIFIED";
      state.problemSubcategory = "prime divisibility";
      state.answer = { headline: "A prime divisor of a square also divides its root.", rows: [] };
      state.teaching = "Write n² as n × n. A prime dividing a product divides at least one factor. Here both factors are n.";
      state.breakdown = [state.teaching];
      state.related = "prime";
    } else if (prime) {
      const n = Number(prime[1]);
      let factor = 2;
      while (factor * factor <= n && n % factor !== 0) factor++;
      const isPrime = n >= 2 && factor * factor > n;
      const why = n < 2 ? "A prime number is at least 2." : isPrime
        ? "No integer divisor from 2 through the integer square root divides " + n + "."
        : n + " = " + factor + " × " + n / factor + ".";
      state.status = "EXACT_ARITHMETIC_RESULT";
      state.deterministicVerdict = isPrime ? "PRIME" : "NOT_PRIME";
      state.problemSubcategory = "primality";
      state.answer = { headline: n + (isPrime ? " is prime." : " is not prime."), rows: [["Check", why]] };
      state.teaching = why;
      state.breakdown = ["A composite number has a divisor at most its square root.", why];
    } else {
      state.problemSubcategory = "unit fractions";
      state.related = "fraction";
      try {
        const result = await window.MathCaseFractionReceipt.calculate(fraction[1], fraction.slice(2));
        state.fractionReceipt = result.receipt;
        state.deterministicVerdict = result.receipt.verdict;
        state.status = "EXACT_ARITHMETIC_RESULT";
        state.answer = { headline: result.left === result.right ? "The fractions match." : "The fractions differ.", rows: [["Target", result.target], ["Sum", result.sum]] };
        state.teaching = "Multiply both sides by the product of the denominators and compare the resulting whole numbers.";
        state.breakdown = [state.teaching, result.left + (result.left === result.right ? " = " : " ≠ ") + result.right];
      } catch (error) {
        state.answer = { headline: "Check the fraction inputs.", rows: [["Input", error.message]] };
        state.teaching = "For the fraction activity choose n of at least 2 and three different positive whole denominators.";
      }
    }
    return state;
  }

  // Equality claims go through the pinned Python v2 checker when the lazy
  // browser engine is available.  If a browser blocks the free Pyodide CDN,
  // the existing local review/teaching route remains fail-closed; it never
  // invents a result or silently upgrades the old receipt schema.
  async function pythonArithmetic(text) {
    if (!window.MathCasePyodide || !/[=]|\bequals?\b|\bis\s+equal\s+to\b/iu.test(text)) return null;
    try {
      const envelope = await window.MathCasePyodide.checkArithmetic(text);
      const data = envelope?.data;
      const receipt = data?.receipt;
      if (!data || !receipt || typeof data.verdict !== "string") return null;
      const equal = data.verdict === "ARITHMETIC_TRUE";
      return {
        schema: "mathcase-plain-pipeline-v2",
        claim: text,
        status: "EXACT_ARITHMETIC_RESULT",
        problemCategory: "Arithmetic",
        problemSubcategory: "exact rational equality",
        deterministicVerdict: data.verdict,
        answer: {
          headline: equal ? "True" : "False",
          rows: [
            ["Left side", receipt.left],
            ["Right side", receipt.right],
            ["Receipt SHA-256", receipt.receipt_sha256]
          ]
        },
        arithmeticReceipt: receipt,
        browserEngine: envelope.browser_engine,
        teaching: `The pinned Python checker evaluated both sides as exact rational numbers: left = ${receipt.left}, right = ${receipt.right}. This browser receipt is replayable; it is not a Lean kernel receipt.`,
        breakdown: [
          "Finite decimals are converted to exact fractions before evaluation.",
          `Left side = ${receipt.left}; right side = ${receipt.right}.`,
          `The Python receipt is ${equal ? "true" : "false"} for this exact wording.`
        ],
        questions: ["Does this exact arithmetic reading match what you meant?", "Would changing a digit change the receipt?"],
        aiGuidance: AI_GUIDANCE,
        events: [
          { type: "intake", claim: text },
          { type: "python_browser_check", source_revision: envelope.browser_engine?.source_revision || "" }
        ]
      };
    } catch {
      return null;
    }
  }

  async function start(claim) {
    const text = String(claim || "").trim();
    if (!text || text.length > 4000) throw new Error("Write between 1 and 4000 characters.");
    const pythonState = await pythonArithmetic(text);
    if (pythonState) {
      pythonState.claimSha256 = await digest(text);
      return pythonState;
    }
    const numberState = await numberQuestion(text);
    if (numberState) {
      numberState.claimSha256 = await digest(text);
      return numberState;
    }
    const motionState = motion(text);
    if (motionState) {
      motionState.claimSha256 = await digest(text);
      if (motionState.formalTarget) {
        motionState.formalTargetSha256 = await digest(motionState.formalTarget);
        motionState.leanSourceSha256 = await digest(motionState.leanSource);
      }
      return motionState;
    }
    let calculatedAnswer = null;
    let match = equality.exec(text);
    if (!match) {
      const question = expressionQuestion.exec(text);
      if (question) {
        const parsed = parseArithmetic(question[1]);
        if (parsed) {
          calculatedAnswer = String(parsed.value);
          match = [text, question[1], calculatedAnswer];
        }
      }
    }
    if (!match) {
      const state = review(text);
      state.claimSha256 = await digest(text);
      return state;
    }
    const left = parseArithmetic(match[1]);
    const right = parseArithmetic(match[2]);
    if (!left || !right) {
      const state = review(text);
      state.teaching = "I recognized an equality shape, but one side is outside the small exact arithmetic language. I left it unchanged for review.";
      state.claimSha256 = await digest(text);
      return state;
    }
    const target = `(${left.compact.replaceAll("^", " ^ ").replaceAll("*", " * ").replaceAll("+", " + ")} : Nat) = ${right.compact.replaceAll("^", " ^ ").replaceAll("*", " * ").replaceAll("+", " + ")}`;
    const trueClaim = left.value === right.value;
    const source = `import Mathlib\n\n${LEAN_GUIDE}theorem mathcase_pipeline_claim : ${target} := by\n  ${trueClaim ? "norm_num" : "-- norm_num should reject this false target"}\n`;
    const state = {
      schema: "mathcase-plain-pipeline-v1",
      claim: text,
      status: "READY_FOR_LEAN_CHECK",
      problemCategory: "Arithmetic",
      problemSubcategory: "whole numbers",
      deterministicVerdict: trueClaim ? "DETERMINISTIC_CHECKED_TRUE" : "DETERMINISTIC_CHECKED_FALSE",
      answer: calculatedAnswer === null
        ? { headline: trueClaim ? "True" : "False", rows: [["Left side", String(left.value)], ["Right side", String(right.value)]] }
        : { headline: calculatedAnswer, rows: [["Calculation", left.compact + " = " + calculatedAnswer]] },
      formalTarget: target,
      leanSource: source,
      teaching: `I parsed natural-number arithmetic and evaluated it exactly: left = ${left.value}, right = ${right.value}. This is a deterministic pre-check, not a Lean kernel receipt. The generated source is a candidate for the pinned checker.`,
      questions: ["Does the natural-number interpretation match what you meant?", "Run the generated source in the pinned Lean environment for a kernel receipt."],
      events: [{ type: "intake", claim: text }]
    };
    state.claimSha256 = await digest(text);
    state.formalTargetSha256 = await digest(target);
    state.leanSourceSha256 = await digest(source);
    return state;
  }

  return { start, digest, topicFromClaim };
})();



