(() => {
  const {
    analyse, closeGaps, optimizeLayout, randomLayout, endpoints, fromStart, inside, distance, project,
    exportLayout, readLayout, AREA_EPS,
  } = FenceGeometry;
  const $ = id => document.getElementById(id);
  const board = $('board');
  const canvas = $('canvas');
  const fieldOverlay = $('field-overlay');
  const showFieldNumbers = $('show-field-numbers');
  const zoomScale = $('zoom-scale');
  const defaultMinScale = Number(zoomScale.min);
  const zoomControls = $('zoom-controls');
  const optimizeButton = $('optimize');
  const exampleButtons = document.querySelectorAll('[data-example]');
  const touchHint = matchMedia('(pointer: coarse)');
  const ctx = canvas.getContext('2d');
  const palette = ['#dbe5bf', '#ead7a7', '#cbded5', '#edcbb9', '#ddd5e8', '#eedabe'];
  const fromPoints = ([x, y], [u, v]) => fromStart(x, y, Math.atan2(v - y, u - x));
  function namedFences(coordinates, pairs) {
    return pairs.map(pair => {
      const names = [...pair];
      const [start, end] = names.map(name => {
        const [x, y] = coordinates[name];
        return [x, -y];
      });
      return { ...fromPoints(start, end), names };
    });
  }
  const square = [
    [[-1, -.5], [0, -.5]], [[0, -.5], [0, .5]], [[0, .5], [-1, .5]], [[-1, .5], [-1, -.5]],
  ].map(pair => fromPoints(...pair));
  const right = [
    [[0, -.5], [1, -.5]], [[1, -.5], [1, .5]], [[1, .5], [0, .5]],
  ].map(pair => fromPoints(...pair));
  function optimalSix() {
    // Numerical root of the two equations in Section 6.8, followed by the attainment construction.
    const area = 1.47585295982967;
    const c = .14162559128580393;
    const s = Math.sqrt(1 - c * c);
    const w = Math.sqrt(1 - 4 * (area - 1) * c * s);
    const sum = (1 - w) / c;
    const difference = -Math.sqrt(1 - w * w) / s;
    const a = (sum + difference) / 2;
    const b = (sum - difference) / 2;
    const B = [-(1 - a) * c, (1 - a) * s];
    const E = [1 + (1 - b) * c, (1 - b) * s];
    const dx = E[0] - B[0], dy = E[1] - B[1];
    const chord = Math.hypot(dx, dy);
    const height = Math.sqrt(1 - chord * chord / 4);
    const coordinates = {
      A: [(B[0] + E[0]) / 2 - height * dy / chord, (B[1] + E[1]) / 2 + height * dx / chord],
      B, C: [a * c, -a * s], D: [1 - b * c, -b * s], E, P: [0, 0], Q: [1, 0],
    };
    return namedFences(coordinates, ['AB', 'BC', 'CD', 'DE', 'EA', 'PQ']);
  }

  // Coordinates from the center of the certified parameter box in outputs/n8/certify_local_maximum.py.
  const eightFenceCandidate = namedFences({
    A: [-.6809866268647816, 1.1915771141260645], B: [-1.4091716214173151, .5061964799463945],
    C: [-.574205442189153, -.044104782586342796], D: [.42285765037946593, .03247974220490662],
    E: [1.2988461212633657, .5148117843485805], F: [.564669051704551, 1.193769832046692],
    G: [-.38119000392767866, .8691921882101108], H: [0, 1], I: [0, .4592812626894154], J: [0, 0],
  }, ['AB', 'BC', 'CD', 'DE', 'EF', 'FG', 'AI', 'HJ']);

  function fourFieldsThreeReflex() {
    // The unit-fence construction in the manuscript's four-field figure.
    const h = Math.sqrt(3) / 4;
    const p = (5 - Math.sqrt(13)) / 4;
    return namedFences({
      A: [0, 0], B: [5 / 4, -h], C: [1, 2 * h],
      U: [1, 0], V: [3 / 4, h], W: [1 / 2, 0],
      P: [p, 0], Q: [5 / 4 - p / 2, -h + 2 * h * p], R: [1 - p / 2, 2 * h * (1 - p)],
    }, ['AU', 'BV', 'CW', 'BP', 'CQ', 'AR']);
  }

  // Numerical unit-fence reconstructions of the handwritten case diagrams.
  // Each pair names a whole fence, including any portions split by a T-junction.
  const proofExamples = {
    fourOne: namedFences({
      A: [0, 0], B: [.877692335774191, .479224544157794], C: [1.755384671548381, 0],
      P: [.047785404513780, .026091077433544], U: [.960900794984459, .433792296079724],
      Q: [.548997810136991, .249879780050673], T: [1.523800858133379, .026812486130315],
      R: [.988801282049637, .149238147324987], S: [.762020393398795, .115010481680367],
    }, ['AB', 'BC', 'PU', 'QT', 'AR', 'SC']),
    fourThree: fourFieldsThreeReflex(),
    threeOne: readLayout(`{
      "format": "fence-lab-v1",
      "vertices": {
        "A": [0.09313785659820711,0.04378871688994068],
        "B": [0.917628930584057,0.6096636756199236],
        "S": [1.655814955586432,0.1716855007400137],
        "C": [1.7776471776546257,0.09940039582644178],
        "P": [0.782300478118064,0.19575882940547032],
        "Q": [1.0696768452057255,0.2591293858997939],
        "R": [1.64255852524497,0.11247818163334712],
        "D": [0.6737964669464125,0.3604702669932273]
      },
      "fences": [
        ["A","B"],
        ["B","S","C"],
        ["A","P","Q"],
        ["P","R","C"],
        ["D","Q","R"],
        ["D","S"]
      ],
      "poses": [
        [0.505383393591132,0.32672619625493216,0.6014940782737642],
        [1.347638054119311,0.35453203572316344,-0.5354908952827279],
        [0.5814073509020148,0.15145905139488683,0.21704066989679943],
        [1.2799738278863069,0.14757961261590175,-0.09650817391215556],
        [1.1581774960956912,0.2364742243132872,-0.25060704322977306],
        [1.1648057112664534,0.26607788386663855,-0.18992451337520794]
      ]
    }`).fences,
    threeTwo: namedFences({
      A: [.018752614219779, -.008673202837489], P: [.937895579690874, .385250912982865],
      B: [1.356672029930995, .645771303837978], Q: [.507568479324458, .117544874787814],
      R: [1.017410736985428, .043114380946573], S: [1.497079694074472, -.026911194257245],
      T: [.626500978993598, .022842907273104], C: [1.560996527587397, -.333131908771654],
    }, ['AP', 'BQ', 'AR', 'QS', 'TC', 'BC']),
    threeHull: namedFences({
      A: [.045714839441236, .006022760319619], P: [.795442972013462, .667768729122744],
      B: [.978837487249700, 1.100605037164466], R: [.588707750292647, .179845139937461],
      S: [1.406637418474307, .196731584271739], C: [1.961204029105193, .041750243933739],
      Q: [1.182844950390928, .669569600580402], D: [.998106066527285, .310901343649649],
    }, ['AP', 'BR', 'BS', 'CQ', 'AD', 'CD']),
    blueOne: namedFences({
      A: [.005020883775775, -.007713206429868], B: [.936164224026709, .356940163096322],
      C: [1.722842913075377, .974302811947857], D: [.736317896984142, 1.137913302523182],
      S: [.469471166937737, .174174321956586], T: [.634299757055773, .769466373618049],
    }, ['AB', 'BC', 'CD', 'DS', 'AT']),
    blueTwo: namedFences({
      A: [-.098482265453074, .065978984937975], B: [.099419525913031, -.914242868000821],
      C: [1.098754118526905, -.877768603012890], D: [.831040087836332, .085729813060056],
      S: [.634277400074040, -.894721330396138], T: [.708577417983369, -.524490885056649],
    }, ['AB', 'BC', 'CD', 'DS', 'AT']),
  };

  const examples = {
    triangle: [
      [[-.5, .3], [.5, .3]], [[.5, .3], [0, .3 - Math.sqrt(3) / 2]],
      [[0, .3 - Math.sqrt(3) / 2], [-.5, .3]],
    ].map(pair => fromPoints(...pair)),
    square,
    optimum: optimalSix(),
    double: [...square, ...right],
    candidate: eightFenceCandidate,
    ...proofExamples,
  };

  const exampleNotes = {
    triangle: 'The unit equilateral triangle attains the three-fence maximum.',
    square: 'The unit square attains the four-fence maximum.',
    optimum: 'The chord divides the pentagon into fields of area 1 and about 0.475853. The arrangement attains the six-fence maximum.',
    double: 'Two unit squares share a fence and attain the seven-fence maximum.',
    candidate: 'This construction gives a lower bound and is the proposed eight-fence maximum. The optimum remains open.',
  };

  const provenMaxima = { 3: '≈ 0.43301', 4: '1', 5: '1', 6: '≈ 1.47585', 7: '2' };
  // Friedman’s table gives approximate decimals except at n = 12.
  const proposedMaxima = {
    8: '2.10306', 9: '2.63630', 10: '3.04687', 11: '3.53721', 12: '4',
    13: '4.16199', 14: '4.74494', 15: '5.06345', 16: '5.53706', 17: '6.01086',
    18: '6.24791', 19: '6.87498', 20: '7.14732', 21: '7.72489', 22: '8.07384',
    23: '8.53463', 24: '9.02394', 25: '9.30077', 26: '9.89324', 27: '10.16136',
    28: '10.73270', 29: '11.08218', 30: '11.53492', 31: '12.03575', 32: '12.43064',
    33: '13.01887', 34: '13.28913', 35: '13.90296', 36: '14.18217', 37: '14.76529',
    38: '15.08152', 39: '15.53725', 40: '16.04172', 41: '16.44841', 42: '17.02275',
    43: '17.34095', 44: '17.91952', 45: '18.17998', 46: '18.82057', 47: '19.15056',
    48: '19.75072', 49: '20.07383', 50: '20.55829',
  };
  const currentExample = () => Object.keys(examples).find(key => examples[key] === fences);
  const storageKey = 'fence-lab-board-v1';
  function restoreBoard() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved) {
        const restored = readLayout(saved.code);
        const example = Object.hasOwn(examples, saved.example) && examples[saved.example];
        if (example && exportLayout(example, analyse(example), restored.description) === saved.code) {
          restored.fences = example;
        }
        return restored;
      }
    } catch {
      // The board still works when browser storage is unavailable or contains an old value.
    }
    return { fences: examples.optimum, description: '' };
  }

  let { fences, description: layoutDescription } = restoreBoard();
  let report = analyse(fences);
  let tool = fences.length ? 'move' : 'draw';
  let selected = -1;
  let focusField = -1;
  let gesture = null;
  const touches = new Map();
  let history = [];
  let future = [];
  let solving = false;
  let rollingLayout = false;
  let width = 0, height = 0, pixelRatio = 1;
  let camera = { x: 0, y: 0, scale: 160 };
  let fitted = true;
  const labelPoints = new WeakMap();
  const fieldButtons = [];
  const statCells = document.querySelectorAll('[data-stat]');
  const fieldColor = i => palette[i % palette.length];
  const fenceAt = p => fences.reduce((hit, fence, i) => {
    const { t, d } = project(p, endpoints(fence));
    const separation = Math.hypot(d, Math.max(-t, 0, t - 1));
    return separation <= hit.d ? { i, d: separation } : hit;
  }, { i: -1, d: 13 / camera.scale }).i;
  const toScreen = p => ({
    x: width / 2 + (p.x - camera.x) * camera.scale,
    y: height / 2 + (p.y - camera.y) * camera.scale,
  });
  const toWorld = p => ({
    x: camera.x + (p.x - width / 2) / camera.scale,
    y: camera.y + (p.y - height / 2) / camera.scale,
  });

  function syncZoomScale() {
    zoomScale.value = String(Number(camera.scale.toPrecision(4)));
  }

  function fit() {
    if (!width || !height) return;
    const points = fences.flatMap(endpoints);
    if (!points.length) {
      camera = { x: 0, y: 0, scale: Math.min(160, width / 4) };
    } else {
      const xs = points.map(p => p.x), ys = points.map(p => p.y);
      const left = Math.min(...xs), right = Math.max(...xs);
      const top = Math.min(...ys), bottom = Math.max(...ys);
      const halfWidth = right / 2 - left / 2;
      const halfHeight = bottom / 2 - top / 2;
      camera = {
        x: left / 2 + right / 2, y: top / 2 + bottom / 2,
        scale: Math.min(190, (width / 2) / (halfWidth + .41), (height / 2) / (halfHeight + .465)),
      };
    }
    zoomScale.min = String(Math.min(defaultMinScale, camera.scale / 4));
    fitted = true;
    syncZoomScale();
    paint();
  }

  function zoom(factor, p = { x: width / 2, y: height / 2 }) {
    setViewAt(camera.scale * factor, toWorld(p), p);
  }

  function setViewAt(scale, anchor, screen) {
    camera.scale = Math.max(Number(zoomScale.min), Math.min(Number(zoomScale.max), scale));
    camera.x = anchor.x - (screen.x - width / 2) / camera.scale;
    camera.y = anchor.y - (screen.y - height / 2) / camera.scale;
    fitted = false;
    syncZoomScale();
    paint();
  }

  function segment(a, b, color, lineWidth) {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  function dot(p, radius, color, border) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  function grid() {
    const { scale, x, y } = camera;
    const step = scale >= 62 ? .2 : scale >= 21 ? .5 : Math.max(2, 2 ** Math.ceil(Math.log2(20 / scale)));
    function drawLines(delta, color) {
      const spacing = delta * scale;
      if (!(spacing > 0 && Number.isFinite(spacing))) return;
      // Advance in screen pixels so a large world coordinate cannot stall the loop.
      const firstLine = (center, span) => {
        const offset = (span / 2 - (center % delta) * scale) % spacing;
        return offset < 0 ? offset + spacing : offset;
      };
      for (let line = firstLine(x, width); line <= width; line += spacing) {
        const pixel = Math.floor(line) + .5;
        segment({ x: pixel, y: 0 }, { x: pixel, y: height }, color, 1);
      }
      for (let line = firstLine(y, height); line <= height; line += spacing) {
        const pixel = Math.floor(line) + .5;
        segment({ x: 0, y: pixel }, { x: width, y: pixel }, color, 1);
      }
    }
    ctx.lineCap = 'butt';
    if (step < 1) drawLines(step, '#eeeee4');
    drawLines(Math.max(1, step), '#dedfd1');
  }

  function trace(path) {
    path.forEach((vertex, i) => {
      const { x, y } = toScreen(vertex);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
  }

  function labelPoint(field) {
    if (labelPoints.has(field)) return labelPoints.get(field);
    const xs = field.path.map(p => p.x), ys = field.path.map(p => p.y);
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    const dx = Math.max(...xs) - x0, dy = Math.max(...ys) - y0;
    let center = { x: x0 + dx / 2, y: y0 + dy / 2 }, best = 0;
    const paths = [field.path, ...field.holes.map(h => h.path)];
    const contains = point => inside(point, field.path) && !field.holes.some(h => inside(point, h.path));
    for (let i = 0; i < 11; i++) {
      for (let j = 0; j < 11; j++) {
        const candidate = { x: x0 + dx * (i + .5) / 11, y: y0 + dy * (j + .5) / 11 };
        if (!contains(candidate)) continue;
        let clearance = Infinity;
        for (const path of paths) {
          for (let k = 0; k < path.length; k++) {
            const a = path[k], b = path[(k + 1) % path.length];
            const ex = b.x - a.x, ey = b.y - a.y;
            const lengthSquared = ex * ex + ey * ey;
            if (!lengthSquared) continue;
            const t = Math.max(0, Math.min(1, ((candidate.x - a.x) * ex + (candidate.y - a.y) * ey) / lengthSquared));
            clearance = Math.min(clearance, distance(candidate, { x: a.x + t * ex, y: a.y + t * ey }));
          }
        }
        if (clearance > best) {
          center = candidate;
          best = clearance;
        }
      }
    }
    // A very thin field can fall between the grid samples. Look just inside a boundary edge.
    if (!best) {
      for (const [i, a] of field.path.entries()) {
        const b = field.path[(i + 1) % field.path.length];
        const vx = b.x - a.x, vy = b.y - a.y;
        const length = Math.hypot(vx, vy);
        if (!length) continue;
        for (let offset = Math.min(dx, dy, length) / 8; offset > 1e-12; offset /= 4) {
          const candidate = { x: (a.x + b.x) / 2 - offset * vy / length, y: (a.y + b.y) / 2 + offset * vx / length };
          if (!contains(candidate)) continue;
          center = candidate;
          best = offset;
          break;
        }
        if (best) break;
      }
    }
    const label = { center, clearance: best };
    labelPoints.set(field, label);
    return label;
  }

  function setFieldFocus(index) {
    focusField = focusField === index ? -1 : index;
    [...$('field-list').querySelectorAll('button'), ...fieldButtons].forEach(button => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.field) === focusField));
    });
    paint();
  }

  function syncFieldLabels() {
    while (fieldButtons.length > report.fields.length) fieldButtons.pop().remove();
    for (let i = 0; i < report.fields.length; i++) {
      if (!fieldButtons[i]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'board-field-label';
        button.textContent = `Field ${i + 1}`;
        button.dataset.field = i;
        button.addEventListener('click', event => {
          // The board gesture handles pointer taps. Keep keyboard activation here.
          if (event.detail === 0) setFieldFocus(i);
        });
        fieldOverlay.append(button);
        fieldButtons.push(button);
      }
      fieldButtons[i].setAttribute('aria-pressed', String(i === focusField));
    }
  }

  function spreadFieldLabels(anchors, top, bottom, rowStep) {
    const positions = [];
    const halfWidth = Math.max(...anchors.map(anchor => anchor.halfWidth));
    const columnStep = 2 * halfWidth + 4;
    const columns = 1 + Math.floor((width - 2 * (halfWidth + 4)) / columnStep);
    const rows = 1 + Math.floor((bottom - top) / rowStep);
    const slots = [];
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        slots.push({
          x: width / 2 + (column - (columns - 1) / 2) * columnStep,
          y: (top + bottom) / 2 + (row - (rows - 1) / 2) * rowStep,
        });
      }
    }
    // Keep the selected field visible if there are more fields than the board can fit.
    const order = slots.length < anchors.length && focusField >= 0
      ? [...anchors.filter(anchor => anchor.i === focusField), ...anchors.filter(anchor => anchor.i !== focusField)]
      : anchors;
    for (const anchor of order) {
      if (!slots.length) break;
      let closest = 0;
      for (let i = 1; i < slots.length; i++) {
        if (distance(anchor, slots[i]) < distance(anchor, slots[closest])) closest = i;
      }
      positions[anchor.i] = slots.splice(closest, 1)[0];
    }
    return positions;
  }

  function paintFieldLabels() {
    let positions = [];
    const top = 59, bottom = height - 64, rowStep = 28;
    const clamp = (value, lower, upper) => Math.max(lower, Math.min(upper, value));
    const offsets = [[0, 0], [0, -32], [0, 32], [65, 0], [-65, 0],
      [65, -32], [-65, -32], [65, 32], [-65, 32], [0, -64], [0, 64]];
    const anchors = report.fields.map((field, i) => {
      const { center, clearance } = labelPoint(field);
      const halfWidth = 27 + 3 * (String(i + 1).length - 1);
      return { i, clearance, halfWidth, ...toScreen(center) };
    }).filter(anchor => anchor.x >= 0 && anchor.x <= width && anchor.y >= 0 && anchor.y <= height)
      .sort((a, b) => b.clearance - a.clearance);

    for (const anchor of anchors) {
      const { i, halfWidth } = anchor;
      const candidates = offsets.map(([dx, dy]) => ({
        x: clamp(anchor.x + dx, halfWidth + 4, width - halfWidth - 4),
        y: clamp(anchor.y + dy, top, bottom),
        halfWidth,
      }));
      // Use a short leader when there is too little room inside the field or another label is close.
      if (anchor.clearance * camera.scale < 10) candidates.push(candidates.shift());
      const position = candidates.find(candidate => positions.every(other =>
        Math.abs(other.x - candidate.x) >= other.halfWidth + halfWidth + 4
        || Math.abs(other.y - candidate.y) >= rowStep));
      if (!position) {
        positions = spreadFieldLabels(anchors, top, bottom, rowStep);
        break;
      }
      positions[i] = position;
    }
    fieldButtons.forEach((button, i) => { button.hidden = !positions[i]; });
    for (const anchor of anchors) {
      const { i, halfWidth } = anchor;
      const position = positions[i];
      if (!position) continue;
      const button = fieldButtons[i];
      button.style.left = `${position.x}px`;
      button.style.top = `${position.y}px`;
      button.style.width = `${2 * halfWidth}px`;
      if (distance(anchor, position) > 12) {
        segment(anchor, position, '#677a60', 1.5);
        dot(anchor, 2.6, '#677a60');
      }
    }
    const popup = $('board-field-area');
    const position = positions[focusField];
    if (position) {
      const area = `${report.fields[focusField].area.toFixed(4)} units²`;
      if (popup.textContent !== area) popup.textContent = area;
      popup.style.left = `${clamp(position.x, 72, width - 72)}px`;
      popup.style.top = `${position.y + (position.y < height - 74 ? 28 : -28)}px`;
    }
    popup.hidden = !position;
  }

  function paint() {
    if (!width || !height) return;
    const scaleRoom = width - zoomControls.offsetWidth - 40;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    grid();
    report.fields.forEach((field, i) => {
      ctx.beginPath();
      trace(field.path);
      field.holes.forEach(h => trace(h.path));
      ctx.fillStyle = field.area > 1 + AREA_EPS ? '#f5d7c4' : fieldColor(i);
      ctx.fill('evenodd');
      if (i === focusField) {
        ctx.lineWidth = 11;
        ctx.strokeStyle = '#64866b';
        ctx.stroke();
      }
    });
    const trouble = new Set(report.conflicts.flatMap(({ i, j }) => [i, j]));
    const open = new Set(report.unsupported);
    ctx.lineCap = 'round';
    report.segments.forEach((line, i) => {
      const [a, b] = line.map(toScreen);
      if (i === selected) segment(a, b, '#bdcfab', 14);
      segment(a, b, trouble.has(i) ? '#ad5834' : '#3b5542', 6);
      for (const [end, point] of [a, b].entries()) {
        if (open.has(2 * i + end)) dot(point, 4.7, '#c88247', '#fff8eb');
        else dot(point, 3.8, '#fbf8eb', '#3b5542');
      }
    });
    fieldOverlay.hidden = !showFieldNumbers.checked;
    if (!fieldOverlay.hidden) paintFieldLabels();
    if (gesture?.kind === 'draw') {
      const [a, b] = endpoints(gesture.preview).map(toScreen);
      segment(a, b, '#7c9974', 6);
      dot(a, 4, '#f6f5ee', '#7c9974');
      dot(b, 4, '#f6f5ee', '#7c9974');
    }
    $('scale-line').style.width = `${camera.scale}px`;
    // Leave room for the zoom controls when a unit takes up most of the board.
    $('scale-line').parentElement.hidden = camera.scale > scaleRoom;
  }

  function say(message = '', error = false) {
    const output = $('feedback');
    output.textContent = message;
    output.dataset.error = error;
    output.hidden = !message;
  }

  function refreshLayoutNote() {
    const note = layoutDescription || exampleNotes[currentExample()] || '';
    $('example-note').textContent = note;
    $('example-note').hidden = !note;
  }

  function refresh() {
    const n = fences.length;
    const state = report.valid ? 'valid' : n === 0 ? 'empty' : 'draft';
    $('layout-state').dataset.state = state;
    $('state-label').textContent = {
      valid: `Valid layout: n=${n}`, empty: 'Empty board', draft: `Draft layout: n=${n}`,
    }[state];
    $('empty-board').hidden = n > 0 || gesture?.kind === 'draw';
    refreshLayoutNote();
    const proven = provenMaxima[n];
    const proposed = proposedMaxima[n];
    const benchmark = proven ?? (proposed && (n === 12 ? proposed : `≈ ${proposed}`));
    const decimals = benchmark?.includes('.') ? 5 : 4;
    $('total-area').hidden = !report.valid;
    $('total').textContent = report.valid ? report.total.toFixed(decimals) : '';
    $('comparison-count').textContent = n;
    $('benchmark-label').textContent = proven ? 'Proven maximum' : 'Proposed maximum';
    $('benchmark-value').textContent = benchmark ? `${benchmark} units²` : '—';
    $('benchmark-source').hidden = !proposed;
    for (const cell of statCells) cell.textContent = report.counts[cell.dataset.stat] ?? '—';
    const open = report.unsupported.length;
    const crossing = report.conflicts.some(item => item.type === 'crossing');
    const overlap = report.conflicts.some(item => item.type === 'overlap');
    const oversize = report.fields.some(f => f.area > 1 + AREA_EPS);
    let score = 'Place at least three fences.';
    if (report.valid) score = 'All problem rules satisfied';
    else if (crossing && overlap) score = 'Fences cross and overlap';
    else if (crossing) score = 'Fences cross at an interior point';
    else if (overlap) score = 'Fences overlap along their length';
    else if (oversize) score = 'A field exceeds the area limit';
    else if (open) score = `Draft · ${open} open endpoint${open === 1 ? '' : 's'}`;
    $('score-status').textContent = score;

    const list = $('field-list');
    list.replaceChildren();
    if (!report.fields.length) {
      const empty = document.createElement('p');
      empty.className = 'field-empty';
      empty.textContent = report.conflicts.length ? 'Resolve fence conflicts to measure fields.' : 'No enclosed fields yet.';
      list.append(empty);
    }
    report.fields.forEach((field, i) => {
      const button = document.createElement('button');
      button.className = 'field-row';
      button.dataset.field = i;
      button.setAttribute('aria-pressed', String(i === focusField));
      const label = document.createElement('span');
      const swatch = document.createElement('i');
      const over = field.area > 1 + AREA_EPS;
      swatch.style.backgroundColor = over ? '#f5d7c4' : fieldColor(i);
      label.append(swatch, `Field ${i + 1}`);
      const value = document.createElement('strong');
      if (over) value.className = 'over';
      value.textContent = `${field.area.toFixed(4)} units²`;
      button.append(label, value);
      button.addEventListener('click', () => setFieldFocus(i));
      list.append(button);
    });
    $('undo').disabled = !history.length || solving;
    $('redo').disabled = !future.length || solving;
    $('remove').disabled = selected < 0 || solving;
    $('close').disabled = fences.length < 3 || solving;
    optimizeButton.disabled = !report.valid || solving;
    $('blank').disabled = solving;
    $('show-layout').disabled = solving;
    $('show-random').disabled = solving && !rollingLayout;
    exampleButtons.forEach(button => { button.disabled = solving; });
    syncFieldLabels();
    paint();
  }

  function update(next) {
    fences = next;
    report = analyse(fences);
    focusField = -1;
    refresh();
  }

  function record(previous, refit = false) {
    history.push({ fences: previous, fit: refit, description: layoutDescription });
    if (history.length > 100) history.shift();
    future = [];
    say();
  }

  function commit(next, refit = false, description = layoutDescription) {
    record(fences, refit);
    layoutDescription = description;
    update(next);
    if (refit) fit();
    saveBoard();
  }

  function saveBoard() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        code: exportLayout(fences, report, layoutDescription), example: currentExample(),
      }));
    } catch {
      // Layout code is still available when the browser blocks local storage.
    }
  }

  function undo() {
    if (!history.length || gesture || solving) return;
    const previous = history.pop();
    future.push({ fences, fit: previous.fit, description: layoutDescription });
    selected = -1;
    say();
    if (previous.fit) {
      layoutDescription = previous.description;
      choose(previous.fences.length ? 'move' : 'draw');
    }
    update(previous.fences);
    if (previous.fit) fit();
    saveBoard();
  }

  function redo() {
    if (!future.length || gesture || solving) return;
    const next = future.pop();
    history.push({ fences, fit: next.fit, description: layoutDescription });
    selected = -1;
    say();
    if (next.fit) {
      layoutDescription = next.description;
      choose(next.fences.length ? 'move' : 'draw');
    }
    update(next.fences);
    if (next.fit) fit();
    saveBoard();
  }

  function removeFence(index = selected) {
    if (!fences[index] || gesture || solving) return;
    selected = -1;
    commit(fences.filter((_, i) => i !== index));
  }

  function choose(next) {
    tool = next;
    fieldOverlay.inert = tool === 'remove';
    document.querySelectorAll('[data-tool]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.tool === tool)));
    const hints = touchHint.matches ? {
      move: 'Drag the background to pan. Pinch with two fingers to zoom.',
      draw: 'Drag in any direction to place a unit fence.',
      remove: 'Tap a fence to remove it.',
    } : {
      move: 'Drag a fence to move it or the background to pan. Right-click a fence to remove it. Scroll to zoom.',
      draw: 'Drag in any direction to place a unit fence. Scroll to zoom.',
      remove: 'Click a fence to remove it.',
    };
    $('tool-hint').textContent = hints[tool];
    canvas.style.cursor = tool === 'move' ? 'default' : 'crosshair';
  }

  function local(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function direction(base, p, event) {
    const a = Math.atan2(p.y - base.y, p.x - base.x);
    return event.shiftKey ? Math.round(a * 12 / Math.PI) * Math.PI / 12 : a;
  }

  function pinchPosition() {
    const [first, second] = touches.values();
    return {
      center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
      span: Math.max(1, distance(first, second)),
    };
  }

  function startPinch() {
    const previous = gesture;
    const { center, span } = pinchPosition();
    gesture = { kind: 'pinch', anchor: toWorld(center), scale: camera.scale, span };
    // A second finger can arrive after the first has already started to drag a fence.
    if (previous?.changed && ['move', 'rotate'].includes(previous.kind)) update(previous.prior);
  }

  board.addEventListener('contextmenu', event => {
    if (event.button !== 2 || event.pointerType === 'touch') return;
    if (event.target !== canvas && !event.target.closest('.board-field-label')) return;
    event.preventDefault();
    if (solving || gesture) return;
    const index = fenceAt(toWorld(local(event)));
    if (index < 0) return;
    canvas.focus({ preventScroll: true });
    removeFence(index);
  });

  board.addEventListener('pointerdown', event => {
    if (solving || ![0, 1].includes(event.button)) return;
    const fieldLabel = event.target.closest('.board-field-label');
    if (event.target !== canvas && !fieldLabel) return;
    const screen = local(event);
    if (event.pointerType === 'touch' && tool !== 'draw') {
      touches.set(event.pointerId, screen);
      if (touches.size >= 2) {
        event.preventDefault();
        if (gesture?.kind !== 'pinch') {
          startPinch();
          for (const pointer of touches.keys()) canvas.setPointerCapture(pointer);
        } else {
          canvas.setPointerCapture(event.pointerId);
        }
        return;
      }
    }
    if (gesture) return;
    event.preventDefault();
    (fieldLabel || canvas).focus({ preventScroll: true });
    const p = toWorld(screen);
    if (event.button === 1 || (fieldLabel && tool === 'move')) {
      gesture = { kind: 'pan', screen, camera: { ...camera } };
      canvas.style.cursor = 'grabbing';
    } else if (tool === 'draw') {
      gesture = { kind: 'draw', start: p, screen, preview: fromStart(p.x, p.y, 0), prior: fences };
      $('empty-board').hidden = true;
    } else if (tool === 'remove') {
      const index = fenceAt(p);
      if (index < 0) return;
      gesture = { kind: 'remove', screen, index };
    } else {
      const handles = selected >= 0 ? endpoints(fences[selected]) : [];
      const handle = handles.findIndex(end => distance(end, p) < 13 / camera.scale);
      if (handle >= 0) {
        gesture = { kind: 'rotate', screen, pivot: handles[1 - handle], handle, prior: fences };
      } else {
        const hit = fenceAt(p);
        if (hit >= 0) {
          selected = hit;
          const [a, b] = endpoints(fences[selected]);
          const endDistance = Math.min(distance(a, p), distance(b, p));
          if (endDistance < 10 / camera.scale) {
            const handle = distance(a, p) < distance(b, p) ? 0 : 1;
            gesture = { kind: 'rotate', screen, pivot: handle === 0 ? b : a, handle, prior: fences };
          } else {
            gesture = { kind: 'move', screen, start: p, prior: fences };
          }
        } else {
          gesture = { kind: 'pan', screen, camera: { ...camera }, clearOnClick: true };
          canvas.style.cursor = 'grabbing';
        }
      }
    }
    if (gesture) {
      gesture.pointer = event.pointerId;
      if (fieldLabel && event.button === 0) gesture.field = Number(fieldLabel.dataset.field);
      canvas.setPointerCapture(event.pointerId);
    }
    refresh();
  });

  function moveGesture(event) {
    if (!gesture && !touches.has(event.pointerId)) return;
    const screen = local(event);
    if (touches.has(event.pointerId)) {
      touches.set(event.pointerId, screen);
      if (gesture?.kind === 'pinch') {
        const { center, span } = pinchPosition();
        setViewAt(gesture.scale * span / gesture.span, gesture.anchor, center);
        return;
      }
    }
    if (!gesture || gesture.pointer !== event.pointerId) return;
    if (!gesture.changed && distance(screen, gesture.screen) < 3) return;
    gesture.changed = true;
    if (gesture.kind === 'remove') return;
    const p = toWorld(screen);
    if (gesture.kind === 'pan') {
      camera.x = gesture.camera.x - (screen.x - gesture.screen.x) / camera.scale;
      camera.y = gesture.camera.y - (screen.y - gesture.screen.y) / camera.scale;
      fitted = false;
      paint();
    } else if (gesture.kind === 'draw') {
      const a = direction(gesture.start, p, event);
      gesture.preview = fromStart(gesture.start.x, gesture.start.y, a);
      paint();
    } else {
      const previous = gesture.prior[selected];
      const next = [...fences];
      if (gesture.kind === 'rotate') {
        const a = direction(gesture.pivot, p, event);
        const moved = fromStart(gesture.pivot.x, gesture.pivot.y, a);
        next[selected] = { ...previous, ...moved, a: gesture.handle === 0 ? a + Math.PI : a };
      } else {
        next[selected] = {
          ...previous, x: previous.x + p.x - gesture.start.x, y: previous.y + p.y - gesture.start.y,
        };
      }
      say();
      update(next);
    }
  }
  board.addEventListener('pointermove', moveGesture);

  function finish(event, cancelled) {
    const touchEnded = touches.delete(event.pointerId);
    if (gesture?.kind === 'pinch' && touchEnded) {
      if (touches.size >= 2) {
        startPinch();
      } else if (touches.size === 1) {
        const [[pointer, screen]] = touches;
        gesture = { kind: 'pan', pointer, screen, camera: { ...camera } };
      } else {
        gesture = null;
        choose(tool);
      }
      return;
    }
    if (!gesture || gesture.pointer !== event.pointerId) return;
    if (!cancelled) moveGesture(event);
    const action = gesture;
    gesture = null;
    choose(tool);
    if (action.field !== undefined && !action.changed && !cancelled) {
      setFieldFocus(action.field);
      return;
    }
    if (action.kind === 'remove' && !action.changed && !cancelled) {
      removeFence(action.index);
      return;
    }
    if (action.kind === 'draw' && action.changed && !cancelled) {
      selected = fences.length;
      commit([...fences, action.preview]);
    } else if (action.clearOnClick && !action.changed && !cancelled) {
      selected = -1;
    } else if (action.changed && ['rotate', 'move'].includes(action.kind)) {
      if (cancelled) update(action.prior);
      else {
        record(action.prior);
        saveBoard();
      }
    }
    refresh();
  }

  board.addEventListener('pointerup', event => finish(event, false));
  board.addEventListener('pointercancel', event => finish(event, true));
  canvas.addEventListener('lostpointercapture', event => finish(event, true));
  board.addEventListener('wheel', event => {
    event.preventDefault();
    if (gesture || !event.deltaY) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
    const amount = Math.max(-250, Math.min(250, event.deltaY * unit));
    zoom(Math.exp(-amount * .0025), local(event));
  }, { passive: false });

  document.addEventListener('keydown', event => {
    if (gesture || solving || document.querySelector('dialog[open]')
        || ['INPUT', 'SUMMARY', 'TEXTAREA'].includes(event.target.tagName)) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(key)) {
      event.preventDefault();
      if (key === 'y' || event.shiftKey) redo();
      else undo();
      return;
    }
    if (event.target !== canvas) return;
    if (key === 'v' || key === 'd') choose(key === 'v' ? 'move' : 'draw');
    if (key === 'escape') {
      selected = -1;
      refresh();
    }
    if ((key === 'pageup' || key === 'pagedown') && fences.length) {
      event.preventDefault();
      const offset = key === 'pagedown' ? 1 : -1;
      const start = selected < 0 && offset < 0 ? 0 : selected;
      selected = (start + offset + fences.length) % fences.length;
      choose('move');
      refresh();
    }
    if (selected < 0) return;
    if (key === 'delete' || key === 'backspace') {
      event.preventDefault();
      removeFence();
    }
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', '[', ']'].includes(key)) {
      event.preventDefault();
      const step = event.shiftKey ? .1 : .02;
      const current = fences[selected];
      const next = [...fences];
      next[selected] = {
        ...current,
        x: current.x + (key === 'arrowright' ? step : key === 'arrowleft' ? -step : 0),
        y: current.y + (key === 'arrowdown' ? step : key === 'arrowup' ? -step : 0),
        a: current.a + (key === ']' ? step : key === '[' ? -step : 0),
      };
      commit(next);
    }
  });

  function loadBoard(next, description = '') {
    if (solving || gesture) return;
    selected = -1;
    choose(next.length ? 'move' : 'draw');
    commit(next, true, description);
  }

  document.querySelectorAll('[data-tool]').forEach(button => button.addEventListener('click', () => choose(button.dataset.tool)));
  exampleButtons.forEach(button => button.addEventListener('click', () => {
    loadBoard(examples[button.dataset.example]);
    $('examples').open = false;
    $('examples').querySelector('summary').focus();
  }));
  document.addEventListener('pointerdown', event => {
    if (!$('examples').contains(event.target)) $('examples').open = false;
  });
  $('blank').addEventListener('click', () => loadBoard([]));
  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);
  $('remove').addEventListener('click', () => removeFence());
  function applyZoomScale() {
    const scale = zoomScale.valueAsNumber;
    if (Number.isFinite(scale)) zoom(scale / camera.scale);
    else syncZoomScale();
  }
  zoomScale.addEventListener('change', applyZoomScale);
  zoomScale.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    applyZoomScale();
  });
  $('zoom-in').addEventListener('click', () => zoom(1.25));
  $('zoom-out').addEventListener('click', () => zoom(.8));
  $('fit').addEventListener('click', fit);
  showFieldNumbers.addEventListener('change', paint);
  $('show-rules').addEventListener('click', () => $('rules').showModal());
  $('hide-rules').addEventListener('click', () => $('rules').close());

  const randomButton = $('show-random');
  const randomCount = $('random-count');
  const randomUp = $('random-count-up');
  const randomDown = $('random-count-down');
  function refreshRandomArrows() {
    const count = randomCount.valueAsNumber;
    randomUp.disabled = count >= Number(randomCount.max);
    randomDown.disabled = count <= Number(randomCount.min);
  }
  randomCount.addEventListener('input', refreshRandomArrows);
  for (const button of [randomUp, randomDown]) {
    button.addEventListener('click', () => {
      if (!Number.isFinite(randomCount.valueAsNumber)) randomCount.value = randomCount.min;
      else if (button === randomUp) randomCount.stepUp();
      else randomCount.stepDown();
      refreshRandomArrows();
    });
  }
  refreshRandomArrows();
  let pendingCount = null;
  $('random-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (gesture || (solving && !rollingLayout) || !randomCount.reportValidity()) return;
    // Keep the latest click during a roll so rapid clicks do not build a backlog.
    pendingCount = randomCount.valueAsNumber;
    if (rollingLayout) return;
    rollingLayout = true;
    randomButton.setAttribute('aria-busy', 'true');
    try {
      while (pendingCount !== null) {
        const count = pendingCount;
        pendingCount = null;
        solving = true;
        refresh();
        const next = await randomLayout(count);
        solving = false;
        if (next) {
          loadBoard(next);
        } else {
          refresh();
          say('Could not generate a valid layout. Try again.', true);
        }
      }
    } catch (error) {
      console.error(error);
      say('Could not generate a valid layout. Try again.', true);
    } finally {
      pendingCount = null;
      rollingLayout = false;
      randomButton.removeAttribute('aria-busy');
      if (solving) {
        solving = false;
        refresh();
      }
    }
  });

  function layoutMode(mode) {
    const exporting = mode === 'export';
    $('export-code').setAttribute('aria-pressed', String(exporting));
    $('import-code').setAttribute('aria-pressed', String(!exporting));
    $('export-panel').hidden = !exporting;
    $('import-panel').hidden = exporting;
    $('layout-message').textContent = '';
    if (exporting) {
      $('layout-description').value = layoutDescription;
      $('export-value').value = exportLayout(fences, report, layoutDescription);
      $('code-guide').textContent = report.valid
        ? 'Vertices use [x, y], with y increasing upward. Each physical fence lists its vertices in order, including T-junctions along its length.'
        : 'This draft code saves fence midpoints and angles for later editing. A valid layout also lists its vertices and junctions.';
    }
  }

  $('show-layout').addEventListener('click', () => {
    if (gesture || solving) return;
    layoutMode(fences.length ? 'export' : 'import');
    $('layout-dialog').showModal();
  });
  $('hide-layout').addEventListener('click', () => $('layout-dialog').close());
  $('export-code').addEventListener('click', () => layoutMode('export'));
  $('import-code').addEventListener('click', () => layoutMode('import'));
  $('layout-description').addEventListener('input', event => {
    layoutDescription = event.target.value.trim();
    $('export-value').value = exportLayout(fences, report, layoutDescription);
    $('layout-message').textContent = '';
    refreshLayoutNote();
    saveBoard();
  });
  $('copy-code').addEventListener('click', async () => {
    const message = $('layout-message');
    try {
      await navigator.clipboard.writeText($('export-value').value);
      message.textContent = 'Layout code copied.';
    } catch {
      $('export-value').focus();
      $('export-value').select();
      message.textContent = touchHint.matches
        ? 'Touch and hold the selected layout code, then choose Copy.'
        : 'Layout code selected. Press Ctrl+C or ⌘C to copy.';
    }
  });
  $('load-code').addEventListener('click', () => {
    let imported;
    try {
      imported = readLayout($('import-value').value);
    } catch (error) {
      $('layout-message').textContent = error.message;
      return;
    }
    loadBoard(imported.fences, imported.description);
    $('import-value').value = '';
    $('layout-dialog').close();
    say('Layout imported.');
  });
  function findClosure(draft) {
    const gap = .18;
    if (typeof Worker === 'undefined' || location.protocol === 'file:') return closeGaps(draft, gap);
    return new Promise((resolve, reject) => {
      let worker;
      const fallBack = () => {
        worker?.terminate();
        resolve(closeGaps(draft, gap));
      };
      try {
        worker = new Worker('geometry.js');
        worker.onmessage = ({ data }) => {
          worker.terminate();
          if (data.error) reject(new Error(data.error));
          else resolve(data.result);
        };
        worker.onerror = event => {
          event.preventDefault();
          fallBack();
        };
        worker.postMessage({ fences: draft, gap });
      } catch {
        fallBack();
      }
    });
  }
  $('close').addEventListener('click', async () => {
    if (solving || gesture) return;
    solving = true;
    refresh();
    say('Looking for nearby contacts…');
    let result;
    try {
      result = await findClosure(fences);
    } catch (error) {
      console.error(error);
    } finally {
      solving = false;
    }
    if (result?.status === 'success') {
      commit(result.fences);
      say('Gaps closed. The layout satisfies all problem rules.');
      return;
    }
    refresh();
    if (result?.status === 'closed') {
      say('The layout already satisfies all problem rules.');
    } else {
      say({
        distant: 'Some endpoints are too far from another fence. Move them closer and try again.',
        oversize: 'A nearby closure exceeded the field area limit. Adjust the layout and try again.',
        noFit: 'No valid closure found nearby. Move any crossed or overlapping fences and bring intended contacts closer.',
        tooFew: 'Place at least three fences before closing gaps.',
      }[result?.status] ?? 'The gaps could not be closed. Try again.', true);
    }
  });
  optimizeButton.addEventListener('click', async () => {
    if (solving || gesture || !report.valid) return;
    solving = true;
    refresh();
    say('Looking for a nearby layout with more area…');
    let result;
    try {
      result = await optimizeLayout(fences, report);
    } catch (error) {
      console.error(error);
      say('The layout could not be optimized.', true);
    } finally {
      solving = false;
    }
    if (result?.status === 'success') {
      commit(result.fences);
      say(`Area increased by ${result.gain.toFixed(6)} units². Use Undo to compare.`);
    } else {
      refresh();
      if (result) say('No nearby improvement found.');
    }
  });

  new ResizeObserver(([entry]) => {
    ({ width, height } = entry.contentRect);
    pixelRatio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    if (fitted) fit();
    else paint();
  }).observe(board);
  choose(tool);
  touchHint.addEventListener('change', () => choose(tool));
  refresh();
})();
