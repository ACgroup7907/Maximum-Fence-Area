(() => {
  const {
    analyse, closeGaps, endpoints, fromStart, inside, distance, project, exportLayout, importLayout, AREA_EPS,
  } = FenceGeometry;
  const $ = id => document.getElementById(id);
  const board = $('board');
  const canvas = $('canvas');
  const touchHint = matchMedia('(pointer: coarse)');
  const ctx = canvas.getContext('2d');
  const palette = ['#dbe5bf', '#ead7a7', '#cbded5', '#edcbb9', '#ddd5e8', '#eedabe'];
  const fromPoints = ([x, y], [u, v]) => fromStart(x, y, Math.atan2(v - y, u - x));
  const square = [
    [[-1, -.5], [0, -.5]], [[0, -.5], [0, .5]], [[0, .5], [-1, .5]], [[-1, .5], [-1, -.5]],
  ].map(pair => fromPoints(...pair));
  const right = [
    [[0, -.5], [1, -.5]], [[1, -.5], [1, .5]], [[1, .5], [0, .5]],
  ].map(pair => fromPoints(...pair));
  const slant = Math.PI / 6;
  const rx = Math.cos(slant), ry = Math.sin(slant);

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
    return ['AB', 'BC', 'CD', 'DE', 'EA', 'PQ'].map(pair => {
      const names = [...pair];
      const [start, end] = names.map(name => {
        const [x, y] = coordinates[name];
        return [x, -y];
      });
      return { ...fromPoints(start, end), names };
    });
  }

  const examples = {
    triangle: [
      [[-.5, .3], [.5, .3]], [[.5, .3], [0, .3 - Math.sqrt(3) / 2]],
      [[0, .3 - Math.sqrt(3) / 2], [-.5, .3]],
    ].map(pair => fromPoints(...pair)),
    square,
    optimum: optimalSix(),
    double: [...square, ...right],
    draft: [...square, ...right.map(({ x, y, a }, i) => ({
      x: x + [.05, .09, .055][i], y: y + [-.055, .017, .055][i], a: a + [-.048, .09, .05][i],
    }))],
    tee: [
      fromStart(-1, -.25, 0), fromStart(0, -.25, 0),
      fromStart(-1 + rx, -.25 + ry, 0), fromStart(rx, -.25 + ry, 0),
      fromStart(-1, -.25, slant), fromStart(1, -.25, slant), fromStart(-.25, -.25, slant),
    ],
  };

  let fences = examples.draft;
  let report = analyse(fences);
  let tool = 'move';
  let selected = -1;
  let focusField = -1;
  let gesture = null;
  const touches = new Map();
  let history = [];
  let future = [];
  let solving = false;
  let width = 0, height = 0, pixelRatio = 1;
  let camera = { x: 0, y: 0, scale: 160 };
  let fitted = true;
  const labelPoints = new WeakMap();
  const fieldButtons = [];
  const statCells = document.querySelectorAll('[data-stat]');
  const format = area => area > 0 && area < .00005 ? area.toExponential(2) : area.toFixed(4);
  const fieldColor = i => palette[i % palette.length];
  const fenceAt = p => [...fences].reduce((hit, fence, i) => {
    const { t, d } = project(p, endpoints(fence));
    return t >= -.06 && t <= 1.06 && Math.abs(d) <= hit.d ? { i, d: Math.abs(d) } : hit;
  }, { i: -1, d: 13 / camera.scale }).i;
  const toScreen = p => ({
    x: width / 2 + (p.x - camera.x) * camera.scale,
    y: height / 2 + (p.y - camera.y) * camera.scale,
  });
  const toWorld = p => ({
    x: camera.x + (p.x - width / 2) / camera.scale,
    y: camera.y + (p.y - height / 2) / camera.scale,
  });

  function fit() {
    const points = fences.flatMap(endpoints);
    if (!points.length) {
      camera = { x: 0, y: 0, scale: Math.min(160, width / 4) };
    } else {
      const xs = points.map(p => p.x), ys = points.map(p => p.y);
      const left = Math.min(...xs), right = Math.max(...xs);
      const top = Math.min(...ys), bottom = Math.max(...ys);
      camera = {
        x: (left + right) / 2, y: (top + bottom) / 2,
        scale: Math.min(190, width / (right - left + .82), height / (bottom - top + .93)),
      };
    }
    fitted = true;
    paint();
  }

  function zoom(factor, p = { x: width / 2, y: height / 2 }) {
    setViewAt(camera.scale * factor, toWorld(p), p);
  }

  function setViewAt(scale, anchor, screen) {
    camera.scale = Math.max(10, Math.min(550, scale));
    camera.x = anchor.x - (screen.x - width / 2) / camera.scale;
    camera.y = anchor.y - (screen.y - height / 2) / camera.scale;
    fitted = false;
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
    const start = toWorld({ x: 0, y: 0 }), end = toWorld({ x: width, y: height });
    const step = camera.scale >= 62 ? .2 : camera.scale >= 21 ? .5
      : Math.max(2, 2 ** Math.ceil(Math.log2(20 / camera.scale)));
    ctx.lineCap = 'butt';
    for (let i = Math.ceil(start.x / step); i <= Math.floor(end.x / step); i++) {
      const x = Math.floor(toScreen({ x: i * step, y: 0 }).x) + .5;
      const major = Math.abs(i * step - Math.round(i * step)) < 1e-8;
      segment({ x, y: 0 }, { x, y: height }, major ? '#dedfd1' : '#eeeee4', 1);
    }
    for (let i = Math.ceil(start.y / step); i <= Math.floor(end.y / step); i++) {
      const y = Math.floor(toScreen({ x: 0, y: i * step }).y) + .5;
      const major = Math.abs(i * step - Math.round(i * step)) < 1e-8;
      segment({ x: 0, y }, { x: width, y }, major ? '#dedfd1' : '#eeeee4', 1);
    }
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
        button.addEventListener('click', () => setFieldFocus(i));
        $('field-overlay').append(button);
        fieldButtons.push(button);
      }
      fieldButtons[i].setAttribute('aria-pressed', String(i === focusField));
    }
  }

  function paintFieldLabels() {
    const positions = [];
    const clamp = (value, lower, upper) => Math.max(lower, Math.min(upper, value));
    const offsets = [[0, 0], [0, -32], [0, 32], [65, 0], [-65, 0],
      [65, -32], [-65, -32], [65, 32], [-65, 32], [0, -64], [0, 64]];
    const anchors = report.fields.map((field, i) => {
      const { center, clearance } = labelPoint(field);
      return { i, clearance, ...toScreen(center) };
    }).sort((a, b) => b.clearance - a.clearance);

    for (const anchor of anchors) {
      const { i } = anchor;
      const button = fieldButtons[i];
      const visible = anchor.x >= 0 && anchor.x <= width && anchor.y >= 0 && anchor.y <= height;
      button.hidden = !visible;
      if (!visible) continue;
      const halfWidth = 29 + 4 * (String(i + 1).length - 1);
      const candidates = offsets.map(([dx, dy]) => ({
        x: clamp(anchor.x + dx, halfWidth + 4, width - halfWidth - 4),
        y: clamp(anchor.y + dy, 44, height - 49),
        halfWidth,
      }));
      // Use a short leader when there is too little room inside the field or another label is close.
      if (anchor.clearance * camera.scale < 10) candidates.push(candidates.shift());
      const position = candidates.find(candidate => positions.every(other =>
        Math.abs(other.x - candidate.x) >= other.halfWidth + halfWidth + 4
        || Math.abs(other.y - candidate.y) >= 29)) ?? candidates[0];
      positions[i] = position;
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
      const area = `${format(report.fields[focusField].area)} units²`;
      if (popup.textContent !== area) popup.textContent = area;
      popup.style.left = `${clamp(position.x, 72, width - 72)}px`;
      popup.style.top = `${position.y + (position.y < height - 74 ? 28 : -28)}px`;
    }
    popup.hidden = !position;
  }

  function paint() {
    if (!width || !height) return;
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
    paintFieldLabels();
    if (gesture?.kind === 'draw') {
      const [a, b] = endpoints(gesture.preview).map(toScreen);
      segment(a, b, '#7c9974', 6);
      dot(a, 4, '#f6f5ee', '#7c9974');
      dot(b, 4, '#f6f5ee', '#7c9974');
    }
    $('scale-line').style.width = `${camera.scale}px`;
    // Keep the scale key out of the way when one unit is wider than the viewport.
    $('scale-line').parentElement.hidden = camera.scale > width - 155;
  }

  function say(message = '', error = false) {
    const output = $('feedback');
    output.textContent = message;
    output.dataset.error = error;
    output.hidden = !message;
  }

  function refresh() {
    const state = report.valid ? 'valid' : fences.length === 0 ? 'empty' : 'draft';
    $('layout-state').dataset.state = state;
    $('state-label').textContent = {
      valid: 'Valid layout', empty: 'Empty board', draft: 'Draft layout',
    }[state];
    $('empty-board').hidden = fences.length > 0 || gesture?.kind === 'draw';
    $('total').textContent = report.conflicts.length ? '—' : format(report.total);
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
      value.textContent = `${format(field.area)} units²`;
      button.append(label, value);
      button.addEventListener('click', () => setFieldFocus(i));
      list.append(button);
    });
    $('undo').disabled = !history.length || solving;
    $('redo').disabled = !future.length || solving;
    $('remove').disabled = selected < 0 || solving;
    $('close').disabled = fences.length < 3 || solving;
    syncFieldLabels();
    paint();
  }

  function update(next) {
    fences = next;
    report = analyse(fences);
    focusField = -1;
    refresh();
  }

  function record(previous) {
    history.push(previous);
    if (history.length > 100) history.shift();
    future = [];
    say();
  }

  function commit(next) {
    record(fences);
    update(next);
  }

  function undo() {
    if (!history.length || gesture || solving) return;
    future.push(fences);
    selected = -1;
    say();
    update(history.pop());
  }

  function redo() {
    if (!future.length || gesture || solving) return;
    history.push(fences);
    selected = -1;
    say();
    update(future.pop());
  }

  function remove() {
    if (selected < 0 || gesture || solving) return;
    const next = fences.filter((_, i) => i !== selected);
    selected = -1;
    commit(next);
  }

  function choose(next) {
    tool = next;
    document.querySelectorAll('[data-tool]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.tool === tool)));
    const hints = touchHint.matches ? {
      move: 'Drag the background to pan. Pinch with two fingers to zoom.',
      draw: 'Drag in any direction to place a unit fence.',
      pan: 'Drag the grid to pan. Pinch with two fingers to zoom.',
    } : {
      move: 'Drag a fence to move it, or drag the background to pan. Scroll to zoom.',
      draw: 'Drag in any direction to place a unit fence. Scroll to zoom.',
      pan: 'Drag the grid to move your view. Scroll to zoom.',
    };
    $('tool-hint').textContent = hints[tool];
    canvas.style.cursor = { move: 'default', draw: 'crosshair', pan: 'grab' }[tool];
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

  board.addEventListener('pointerdown', event => {
    if (solving || ![0, 1].includes(event.button)) return;
    const screen = local(event);
    const onCanvas = event.target === canvas;
    if (event.pointerType === 'touch' && tool !== 'draw' &&
        (onCanvas || event.target.closest('.board-field-label'))) {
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
    if (gesture || !onCanvas) return;
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    const p = toWorld(screen);
    if (tool === 'pan' || event.button === 1) {
      gesture = { kind: 'pan', screen, camera: { ...camera } };
      canvas.style.cursor = 'grabbing';
    } else if (tool === 'draw') {
      gesture = { kind: 'draw', start: p, screen, preview: fromStart(p.x, p.y, 0), prior: fences };
      $('empty-board').hidden = true;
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
      canvas.setPointerCapture(event.pointerId);
    }
    refresh();
  });

  board.addEventListener('pointermove', event => {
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
    const p = toWorld(screen);
    if (!gesture.changed && distance(screen, gesture.screen) < 3) return;
    gesture.changed = true;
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
  });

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
    const action = gesture;
    gesture = null;
    choose(tool);
    if (action.kind === 'draw' && action.changed && !cancelled) {
      selected = fences.length;
      commit([...fences, action.preview]);
    } else if (action.clearOnClick && !action.changed && !cancelled) {
      selected = -1;
    } else if (action.changed && ['rotate', 'move'].includes(action.kind)) {
      if (cancelled) update(action.prior);
      else record(action.prior);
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
    if (['v', 'd', 'h'].includes(key)) choose({ v: 'move', d: 'draw', h: 'pan' }[key]);
    if (key === 'escape') {
      selected = -1;
      refresh();
    }
    if (key === 'tab' && fences.length) {
      const index = selected < 0 && event.shiftKey ? fences.length - 1 : selected + (event.shiftKey ? -1 : 1);
      if (index < 0 || index >= fences.length) {
        selected = -1;
        refresh();
      } else {
        event.preventDefault();
        selected = index;
        choose('move');
        refresh();
      }
    }
    if (selected < 0) return;
    if (key === 'delete' || key === 'backspace') {
      event.preventDefault();
      remove();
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

  function loadExample(next) {
    if (solving || gesture) return;
    selected = -1;
    choose(next.length ? 'move' : 'draw');
    commit(next);
    fit();
  }

  document.querySelectorAll('[data-tool]').forEach(button => button.addEventListener('click', () => choose(button.dataset.tool)));
  document.querySelectorAll('[data-example]').forEach(button => button.addEventListener('click', () => {
    loadExample(examples[button.dataset.example]);
    $('examples').open = false;
    $('examples').querySelector('summary').focus();
  }));
  document.addEventListener('pointerdown', event => {
    if (!$('examples').contains(event.target)) $('examples').open = false;
  });
  $('blank').addEventListener('click', () => loadExample([]));
  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);
  $('remove').addEventListener('click', remove);
  $('zoom-in').addEventListener('click', () => zoom(1.25));
  $('zoom-out').addEventListener('click', () => zoom(.8));
  $('fit').addEventListener('click', fit);
  $('show-rules').addEventListener('click', () => $('rules').showModal());
  $('hide-rules').addEventListener('click', () => $('rules').close());

  function layoutMode(mode) {
    const exporting = mode === 'export';
    $('export-code').setAttribute('aria-pressed', String(exporting));
    $('import-code').setAttribute('aria-pressed', String(!exporting));
    $('export-panel').hidden = !exporting;
    $('import-panel').hidden = exporting;
    $('layout-message').textContent = '';
    if (exporting) {
      $('export-value').value = exportLayout(fences, report);
      $('export-ready').hidden = !report.valid;
      $('export-empty').hidden = report.valid;
    }
  }

  $('show-layout').addEventListener('click', () => {
    if (gesture || solving) return;
    layoutMode(report.valid ? 'export' : 'import');
    $('layout-dialog').showModal();
  });
  $('hide-layout').addEventListener('click', () => $('layout-dialog').close());
  $('export-code').addEventListener('click', () => layoutMode('export'));
  $('import-code').addEventListener('click', () => layoutMode('import'));
  $('copy-code').addEventListener('click', async () => {
    const message = $('layout-message');
    try {
      await navigator.clipboard.writeText($('export-value').value);
      message.textContent = 'Layout code copied.';
    } catch {
      $('export-value').focus();
      $('export-value').select();
      message.textContent = 'Layout code selected. Press Ctrl+C or ⌘C to copy.';
    }
  });
  $('load-code').addEventListener('click', () => {
    let imported;
    try {
      imported = importLayout($('import-value').value);
    } catch (error) {
      $('layout-message').textContent = error.message;
      return;
    }
    loadExample(imported);
    $('import-value').value = '';
    $('layout-dialog').close();
    say('Layout imported.');
  });
  $('tolerance').addEventListener('input', event => {
    $('tolerance-value').textContent = `${Number(event.target.value).toFixed(2)} units`;
  });
  $('close').addEventListener('click', () => {
    if (solving || gesture) return;
    solving = true;
    refresh();
    say('Looking for nearby contacts…');
    setTimeout(() => {
      let result;
      try {
        result = closeGaps(fences, Number($('tolerance').value));
      } finally {
        solving = false;
        refresh();
      }
      if (result.status === 'success') {
        commit(result.fences);
        say('Gaps closed. The layout satisfies all problem rules.');
      } else if (result.status === 'closed') {
        say('The layout already satisfies all problem rules.');
      } else {
        say({
          distant: 'Some endpoints are too far from another fence. Move them closer or increase the gap tolerance.',
          oversize: 'A nearby closure exceeded the field area limit. Adjust the layout and try again.',
          noFit: 'No valid closure found nearby. Move any crossed or overlapping fences and bring intended contacts closer.',
          tooFew: 'Place at least three fences before closing gaps.',
        }[result.status], true);
      }
    }, 45);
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
