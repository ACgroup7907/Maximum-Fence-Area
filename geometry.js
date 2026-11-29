/* Unit fences are stored as a midpoint (x, y) and an angle a, in radians. */
const FenceGeometry = (() => {
  const EPS = 2e-7;
  const AREA_EPS = 1e-8;
  const dot = (ax, ay, bx, by) => ax * bx + ay * by;
  const cross = (ax, ay, bx, by) => ax * by - ay * bx;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function endpoints({ x, y, a }) {
    const dx = Math.cos(a) / 2;
    const dy = Math.sin(a) / 2;
    return [{ x: x - dx, y: y - dy }, { x: x + dx, y: y + dy }];
  }

  function fromStart(x, y, a) {
    return { x: x + Math.cos(a) / 2, y: y + Math.sin(a) / 2, a };
  }

  function project(point, [a, b]) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return {
      t: dot(point.x - a.x, point.y - a.y, dx, dy),
      d: cross(dx, dy, point.x - a.x, point.y - a.y),
    };
  }

  function conflict(first, second) {
    const [a, b] = first;
    const [c, d] = second;
    const rx = b.x - a.x, ry = b.y - a.y;
    const sx = d.x - c.x, sy = d.y - c.y;
    const p = project(c, first), q = project(d, first);
    if (Math.max(Math.abs(p.d), Math.abs(q.d)) <= EPS) {
      const overlap = Math.min(1, Math.max(p.t, q.t)) - Math.max(0, Math.min(p.t, q.t));
      return overlap > EPS ? 'overlap' : null;
    }
    const determinant = cross(rx, ry, sx, sy);
    if (Math.abs(determinant) < 1e-12) return null;
    const t = cross(c.x - a.x, c.y - a.y, sx, sy) / determinant;
    const u = cross(c.x - a.x, c.y - a.y, rx, ry) / determinant;
    return t > EPS && t < 1 - EPS && u > EPS && u < 1 - EPS ? 'crossing' : null;
  }

  function polygonArea(path) {
    const origin = path[0];
    return path.reduce((sum, p, i) => {
      const q = path[(i + 1) % path.length];
      return sum + cross(p.x - origin.x, p.y - origin.y, q.x - origin.x, q.y - origin.y);
    }, 0) / 2;
  }

  function inside(p, path) {
    let contained = false;
    for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
      const a = path[i], b = path[j];
      if ((a.y > p.y) !== (b.y > p.y)
          && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) {
        contained = !contained;
      }
    }
    return contained;
  }

  function analyse(fences) {
    const segments = fences.map(endpoints);
    const points = segments.flat();
    const parents = points.map((_, i) => i);
    function root(i) {
      while (parents[i] !== i) {
        parents[i] = parents[parents[i]];
        i = parents[i];
      }
      return i;
    }
    const contacts = points.map(() => []);
    const supported = points.map(() => false);
    const conflicts = [];
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const type = conflict(segments[i], segments[j]);
        if (type) conflicts.push({ type, i, j });
        for (let p = 2 * i; p <= 2 * i + 1; p++) {
          for (let q = 2 * j; q <= 2 * j + 1; q++) {
            if (distance(points[p], points[q]) <= EPS) {
              parents[root(q)] = root(p);
              supported[p] = supported[q] = true;
            }
          }
        }
        for (const [source, target] of [[i, j], [j, i]]) {
          for (let p = 2 * source; p <= 2 * source + 1; p++) {
            const { t, d } = project(points[p], segments[target]);
            if (t > EPS && t < 1 - EPS && Math.abs(d) <= EPS) {
              contacts[p].push({ target, t });
              supported[p] = true;
            }
          }
        }
      }
    }

    const unsupported = points.flatMap((_, i) => supported[i] ? [] : [i]);
    let fields = [];
    let fenceVertices = [];
    let counts = { n: fences.length, b: null, f: null, J: null, Jb: null, r: null };
    if (!conflicts.length) {
      const cuts = segments.map((_, i) => [{ t: 0, id: root(2 * i) }, { t: 1, id: root(2 * i + 1) }]);
      contacts.forEach((list, i) => {
        for (const { target, t } of list) cuts[target].push({ t, id: root(i) });
      });
      const neighbors = points.map(() => new Map());
      fenceVertices = cuts.map(line => [...new Set(line.sort((a, b) => a.t - b.t).map(({ id }) => id))]);
      for (const [fence, nodes] of fenceVertices.entries()) {
        for (let j = 1; j < nodes.length; j++) {
          neighbors[nodes[j - 1]].set(nodes[j], fence);
          neighbors[nodes[j]].set(nodes[j - 1], fence);
        }
      }
      const regions = findFields(points, neighbors);
      fields = regions.fields;
      counts = countArrangement(fenceVertices, neighbors, regions);
    }
    return {
      segments, unsupported, conflicts, fields, fenceVertices, counts,
      total: fields.reduce((sum, f) => sum + f.area, 0),
      valid: fences.length >= 3 && !unsupported.length && !conflicts.length
        && fields.length > 0 && fields.every(f => f.area <= 1 + AREA_EPS),
    };
  }

  function countArrangement(fenceVertices, neighbors, { fields, outerBoundary }) {
    const endpointCounts = neighbors.map(() => 0);
    const throughVertices = new Set();
    for (const vertices of fenceVertices) {
      endpointCounts[vertices[0]]++;
      endpointCounts[vertices.at(-1)]++;
      for (const vertex of vertices.slice(1, -1)) throughVertices.add(vertex);
    }
    const junctions = new Set(endpointCounts.flatMap((count, vertex) =>
      count >= 2 && !throughVertices.has(vertex) ? [vertex] : []));
    const boundaryJunctions = new Set();
    const reflexJunctions = new Set();
    for (const { ids } of outerBoundary) {
      for (const [i, vertex] of ids.entries()) {
        if (junctions.has(vertex)) boundaryJunctions.add(vertex);
        if (!throughVertices.has(vertex)) continue;
        const previous = ids[(i + ids.length - 1) % ids.length];
        const next = ids[(i + 1) % ids.length];
        // A straight boundary passage uses two pieces of the same physical fence.
        if (neighbors[vertex].get(previous) !== neighbors[vertex].get(next)) reflexJunctions.add(vertex);
      }
    }
    return {
      n: fenceVertices.length,
      b: countCyclicBlocks(neighbors),
      f: fields.length,
      J: junctions.size,
      Jb: boundaryJunctions.size,
      r: reflexJunctions.size,
    };
  }

  function countCyclicBlocks(neighbors) {
    // Pop each biconnected block from the DFS edge stack. Single-edge blocks are bridges.
    const discovered = neighbors.map(() => -1);
    const low = neighbors.map(() => -1);
    const edges = [];
    let time = 0;
    let blocks = 0;
    function visit(vertex, parent) {
      discovered[vertex] = low[vertex] = time++;
      for (const next of neighbors[vertex].keys()) {
        if (next === parent) continue;
        if (discovered[next] === -1) {
          const treeEdge = [vertex, next];
          edges.push(treeEdge);
          visit(next, vertex);
          low[vertex] = Math.min(low[vertex], low[next]);
          if (low[next] >= discovered[vertex]) {
            if (edges.at(-1) !== treeEdge) blocks++;
            edges.length = edges.lastIndexOf(treeEdge);
          }
        } else if (discovered[next] < discovered[vertex]) {
          edges.push([vertex, next]);
          low[vertex] = Math.min(low[vertex], discovered[next]);
        }
      }
    }
    for (const [vertex, adjacent] of neighbors.entries()) {
      if (adjacent.size && discovered[vertex] === -1) visit(vertex, -1);
    }
    return blocks;
  }

  function layoutVertices(fences, report) {
    const points = report.segments.flat();
    const names = new Map();
    const reserved = new Set();
    for (const [i, path] of report.fenceVertices.entries()) {
      for (const [vertex, name] of [[path[0], fences[i].names?.[0]], [path.at(-1), fences[i].names?.[1]]]) {
        if (!name || names.has(vertex) || reserved.has(name)) continue;
        names.set(vertex, name);
        reserved.add(name);
      }
    }
    let number = 1;
    const vertices = new Map();
    const paths = report.fenceVertices.map(path => path.map(vertex => {
      if (!names.has(vertex)) {
        while (reserved.has(`V${number}`)) number++;
        names.set(vertex, `V${number++}`);
      }
      const name = names.get(vertex);
      vertices.set(name, [points[vertex].x, -points[vertex].y]);
      return name;
    }));
    return { vertices, paths };
  }

  function exportLayout(fences, report) {
    if (!report.valid) return '';
    const { vertices, paths } = layoutVertices(fences, report);
    const encode = JSON.stringify;
    const vertexLines = [...vertices].map(([name, point]) => `    ${encode(name)}: ${encode(point)}`);
    const fenceLines = paths.map(path => `    ${encode(path)}`);
    // At a numerically fitted joint, the shared point need not equal both endpoints bit for bit.
    // Midpoints and angles preserve the measured geometry at full precision on reimport.
    const poseLines = fences.map(({ x, y, a }) => `    ${encode([x, -y, -a])}`);
    return [
      '{', '  "format": "fence-lab-v1",', '  "vertices": {', vertexLines.join(',\n'),
      '  },', '  "fences": [', fenceLines.join(',\n'), '  ],', '  "poses": [',
      poseLines.join(',\n'), '  ]', '}',
    ].join('\n');
  }

  function importLayout(code) {
    let data;
    try { data = JSON.parse(code); }
    catch { throw new Error('Paste a complete JSON layout code.'); }
    if (data?.format !== 'fence-lab-v1') throw new Error('This is not a Fence Lab layout code.');
    if (!data.vertices || typeof data.vertices !== 'object' || Array.isArray(data.vertices)
        || !Array.isArray(data.fences)) throw new Error('The code needs vertices and a list of fences.');
    const vertices = new Map(Object.entries(data.vertices));
    const tuple = (value, size) => Array.isArray(value) && value.length === size && value.every(Number.isFinite);
    for (const [name, coordinate] of vertices) {
      if (!/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(name) || !tuple(coordinate, 2)) {
        throw new Error('Each vertex needs a name and two finite coordinates.');
      }
    }
    const poses = data.poses;
    if (poses !== undefined && (!Array.isArray(poses) || poses.length !== data.fences.length)) {
      throw new Error('The saved positions must match the list of fences.');
    }
    const fences = data.fences.map((path, i) => {
      const name = `Fence ${i + 1}`;
      if (!Array.isArray(path) || path.length < 2 || new Set(path).size !== path.length
          || path.some(vertex => !vertices.has(vertex))) {
        throw new Error(`${name} must list distinct, known vertices in order.`);
      }
      const names = [path[0], path.at(-1)];
      if (poses === undefined) {
        const [[x, y], [u, v]] = names.map(vertex => vertices.get(vertex));
        if (Math.abs(Math.hypot(u - x, v - y) - 1) > 4 * EPS) {
          throw new Error(`${name} must be one unit long.`);
        }
        return { x: (x + u) / 2, y: -(y + v) / 2, a: Math.atan2(y - v, u - x), names };
      }
      if (!tuple(poses[i], 3)) throw new Error(`${name} needs a finite saved position and angle.`);
      const [midX, midY, angle] = poses[i];
      return { x: midX, y: -midY, a: -angle, names };
    });
    if (fences.some(fence => {
      const [p, q] = endpoints(fence);
      return !(Math.abs(distance(p, q) - 1) <= EPS);
    })) throw new Error('The fence coordinates are outside the supported numerical precision.');
    const report = analyse(fences);
    if (!report.valid) throw new Error('This layout does not satisfy the fence rules.');
    const resolved = layoutVertices(fences, report);
    if (resolved.vertices.size !== vertices.size || resolved.paths.some((path, i) =>
      path.length !== data.fences[i].length || path.some((vertex, j) => vertex !== data.fences[i][j]))) {
      throw new Error('The vertex names or junctions do not match the fence geometry.');
    }
    for (const [name, [x, y]] of resolved.vertices) {
      const [u, v] = vertices.get(name);
      if (Math.hypot(x - u, y - v) > 4 * EPS) throw new Error(`The coordinates of ${name} disagree with the saved fences.`);
    }
    return fences;
  }

  function findFields(points, neighbors) {
    const around = neighbors.map((adjacent, i) => [...adjacent.keys()].sort((a, b) => {
      const { x, y } = points[i];
      return Math.atan2(points[a].y - y, points[a].x - x)
        - Math.atan2(points[b].y - y, points[b].x - x);
    }));
    const seen = around.map(() => new Set());
    const component = around.map(() => -1);
    const indices = around.map(list => new Map(list.map((v, index) => [v, index])));
    const fields = [], outerWalks = [];
    for (let i = 0; i < around.length; i++) {
      if (component[i] < 0) {
        const stack = [i];
        component[i] = i;
        while (stack.length) {
          for (const j of around[stack.pop()]) {
            if (component[j] >= 0) continue;
            component[j] = i;
            stack.push(j);
          }
        }
      }
      for (const j of around[i]) {
        if (seen[i].has(j)) continue;
        const ids = [];
        let u = i, v = j;
        // Taking the previous ray at every vertex keeps the same face on the left.
        do {
          ids.push(u);
          seen[u].add(v);
          const next = around[v][(indices[v].get(u) + around[v].length - 1) % around[v].length];
          u = v;
          v = next;
        } while (u !== i || v !== j);
        const path = ids.map(id => points[id]);
        const area = polygonArea(path);
        const walk = { ids, path, area, component: component[i] };
        if (area > EPS * EPS) fields.push({ ...walk, holes: [], netArea: area });
        else outerWalks.push(walk);
      }
    }
    // The exterior walk of a nested component cuts a hole out of its host face.
    const outerBoundary = [];
    for (const walk of outerWalks) {
      const host = fields.filter(field => field.component !== walk.component
        && field.area > -walk.area && inside(walk.path[0], field.path))
        .sort((a, b) => a.area - b.area)[0];
      if (!host) outerBoundary.push(walk);
      else if (walk.area < -EPS * EPS) {
        host.holes.push(walk);
        host.netArea += walk.area;
      }
    }
    for (const field of fields) field.area = field.netArea;
    return { fields, outerBoundary };
  }

  function contactChoices(segments, gap) {
    const points = segments.flat();
    const choices = points.map(() => []);
    const exact = [];
    function add(p, target, cost, q = -1) {
      const c = { p, q, target, cost, key: q >= 0 ? `e${p}:${q}` : `t${p}:${target}` };
      choices[p].push(c);
      if (q >= 0) choices[q].push(c);
      if (cost < EPS / 2) exact.push(c);
    }
    for (let p = 0; p < points.length; p++) {
      for (let q = p + 1; q < points.length; q++) {
        if ((p >> 1) === (q >> 1)) continue;
        const d = distance(points[p], points[q]);
        if (d <= gap) add(p, -1, d, q);
      }
      segments.forEach((segment, target) => {
        if (target === (p >> 1)) return;
        const { t, d } = project(points[p], segment);
        if (t > EPS && t < 1 - EPS && Math.abs(d) <= gap) add(p, target, Math.abs(d));
      });
    }
    return { choices, exact };
  }

  function contactPlans(choices, fixed, gap, limit) {
    const initial = { contacts: fixed, covered: new Set(), cost: 0 };
    for (const { p, q } of fixed) {
      initial.covered.add(p);
      if (q >= 0) initial.covered.add(q);
    }
    const completed = new Map();
    let beam = [initial];
    while (beam.length && completed.size < limit) {
      const next = new Map();
      for (const state of beam) {
        let p = -1;
        for (let i = 0; i < choices.length; i++) {
          if (state.covered.has(i)) continue;
          if (p < 0 || choices[i].length < choices[p].length) p = i;
        }
        if (p < 0) {
          completed.set(state.key ?? '', state);
          continue;
        }
        for (const c of choices[p]) {
          const contacts = [...state.contacts, c];
          const key = contacts.map(item => item.key).sort().join(',');
          if (next.has(key)) continue;
          const covered = new Set(state.covered).add(c.p);
          if (c.q >= 0) covered.add(c.q);
          // Two nearby endpoints generally describe a corner better than two T contacts.
          const cost = state.cost + c.cost ** 2 + (c.q < 0 ? (gap * .17) ** 2 : 0);
          next.set(key, { contacts, covered, cost, key });
        }
      }
      beam = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, limit);
    }
    return [...completed.values()].sort((a, b) => a.cost - b.cost).slice(0, limit);
  }

  function solveLinear(matrix, rhs) {
    const n = rhs.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const ratio = matrix[j][i] / matrix[i][i];
        if (!ratio) continue;
        for (let k = i + 1; k < n; k++) matrix[j][k] -= ratio * matrix[i][k];
        rhs[j] -= ratio * rhs[i];
      }
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j < n; j++) rhs[i] -= matrix[i][j] * rhs[j];
      rhs[i] /= matrix[i][i];
    }
    return rhs;
  }

  function fitContacts(fences, contacts, start = fences, cappedFields = []) {
    const original = fences.flatMap(({ x, y, a }) => [x, y, a]);
    const read = v => fences.map((fence, i) => ({ ...fence, x: v[3 * i], y: v[3 * i + 1], a: v[3 * i + 2] }));
    let values = start.flatMap(({ x, y, a }) => [x, y, a]);
    function residuals(vector, weight) {
      const segments = read(vector).map(endpoints);
      const points = segments.flat();
      const result = [];
      for (const { p, q, target } of contacts) {
        const a = points[p];
        if (q >= 0) {
          result.push(a.x - points[q].x, a.y - points[q].y);
        } else {
          const { t, d } = project(a, segments[target]);
          result.push(d, Math.min(0, t) + Math.max(0, t - 1));
        }
      }
      for (const field of cappedFields) {
        const areaOf = walk => polygonArea(walk.ids.map(id => points[id]));
        const area = areaOf(field) + field.holes.reduce((sum, walk) => sum + areaOf(walk), 0);
        result.push(Math.max(0, area - 1));
      }
      return result.concat(vector.map((value, i) =>
        (value - original[i]) * weight * (i % 3 === 2 ? .5 : 1)));
    }
    const norm = array => array.reduce((sum, x) => sum + x * x, 0);
    for (const weight of [.035, .001, .000001]) {
      let damping = 1e-5;
      for (let iter = 0; iter < 23; iter++) {
        const r = residuals(values, weight);
        if (r.slice(0, r.length - values.length).every(x => Math.abs(x) < EPS / 25)) break;
        const columns = values.map((value, i) => {
          const step = 1e-5;
          values[i] = value + step;
          const forward = residuals(values, weight);
          values[i] = value - step;
          const backward = residuals(values, weight);
          values[i] = value;
          return forward.map((x, j) => (x - backward[j]) / (2 * step));
        });
        const product = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
        const matrix = columns.map((a, i) => columns.map((b, j) => product(a, b) + (i === j ? damping : 0)));
        const delta = solveLinear(matrix, columns.map(column => -product(column, r)));
        const trial = values.map((value, i) => value + delta[i]);
        if (norm(residuals(trial, weight)) < norm(r)) {
          values = trial;
          damping = Math.max(1e-11, damping / 4);
          if (norm(delta) < 1e-21) break;
        } else {
          damping *= 8;
        }
      }
    }
    return read(values);
  }

  function closeGaps(fences, gap) {
    const before = analyse(fences);
    if (before.valid) return { status: 'closed', fences, report: before };
    if (fences.length < 3) return { status: 'tooFew' };
    const { choices, exact } = contactChoices(before.segments, gap);
    const missing = choices.flatMap((list, i) => list.length ? [] : [i]);
    if (missing.length) return { status: 'distant', missing };
    let sawOversize = false;
    const attempted = new Set();
    const beforePoints = before.segments.flat();
    for (const fixed of exact.length ? [exact, []] : [[]]) {
      const plans = contactPlans(choices, fixed, gap, 18);
      for (const { contacts, key } of plans) {
        if (attempted.has(key)) continue;
        attempted.add(key);
        let fitted = fitContacts(fences, contacts);
        let report = analyse(fitted);
        if (!report.conflicts.length && !report.unsupported.length && report.fields.some(f => f.area > 1 + AREA_EPS)) {
          sawOversize = true;
          fitted = fitContacts(fences, contacts, fitted, report.fields);
          report = analyse(fitted);
        }
        if (!report.valid) continue;
        const nearby = report.segments.flat().every((p, i) => distance(p, beforePoints[i]) <= 1.5 * gap);
        if (nearby) return { status: 'success', fences: fitted };
      }
    }
    return { status: sawOversize ? 'oversize' : 'noFit' };
  }

  return { analyse, closeGaps, endpoints, fromStart, inside, distance, project, exportLayout, importLayout, AREA_EPS };
})();

if (typeof module !== 'undefined') module.exports = FenceGeometry;
