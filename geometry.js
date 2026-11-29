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
    let outerBoundary = [];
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
      outerBoundary = regions.outerBoundary;
      counts = countArrangement(fenceVertices, neighbors, regions);
    }
    return {
      segments, unsupported, conflicts, fields, outerBoundary, fenceVertices, counts,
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

  function exportLayout(fences, report, description = '') {
    if (!report.valid) {
      return JSON.stringify({
        format: 'fence-lab-draft-v1',
        ...(description && { description }),
        fences: fences.map(({ x, y, a, names }) => ({ x, y: -y, angle: -a, names })),
      }, null, 2);
    }
    const { vertices, paths } = layoutVertices(fences, report);
    const encode = JSON.stringify;
    const vertexLines = [...vertices].map(([name, point]) => `    ${encode(name)}: ${encode(point)}`);
    const fenceLines = paths.map(path => `    ${encode(path)}`);
    // At a numerically fitted joint, the shared point need not equal both endpoints bit for bit.
    // Midpoints and angles preserve the measured geometry at full precision on reimport.
    const poseLines = fences.map(({ x, y, a }) => `    ${encode([x, -y, -a])}`);
    return [
      '{', '  "format": "fence-lab-v1",',
      ...(description ? [`  "description": ${encode(description)},`] : []),
      '  "vertices": {', vertexLines.join(',\n'),
      '  },', '  "fences": [', fenceLines.join(',\n'), '  ],', '  "poses": [',
      poseLines.join(',\n'), '  ]', '}',
    ].join('\n');
  }

  function checkPrecision(fences) {
    if (fences.some(fence => {
      const [p, q] = endpoints(fence);
      return !(Math.abs(distance(p, q) - 1) <= EPS);
    })) throw new Error('The fence coordinates are outside the supported numerical precision.');
    return fences;
  }

  function readLayout(code) {
    let data;
    try { data = JSON.parse(code); }
    catch { throw new Error('Paste a complete JSON layout code.'); }
    const fences = importFences(data);
    const description = typeof data.description === 'string' ? data.description : '';
    return { fences, description };
  }

  function importFences(data) {
    const validName = name => typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(name);
    if (data?.format === 'fence-lab-draft-v1') {
      if (!Array.isArray(data.fences)) throw new Error('This draft needs a list of fences.');
      const fences = data.fences.map((fence, i) => {
        if (!fence || ![fence.x, fence.y, fence.angle].every(Number.isFinite)) {
          throw new Error(`Fence ${i + 1} needs a finite midpoint and angle.`);
        }
        const { x, y, angle, names } = fence;
        if (names !== undefined && (!Array.isArray(names) || names.length !== 2 || !names.every(validName))) {
          throw new Error(`Fence ${i + 1} needs two vertex names.`);
        }
        return { x, y: -y, a: -angle, names };
      });
      return checkPrecision(fences);
    }
    if (data?.format !== 'fence-lab-v1') throw new Error('This is not a Fence Lab layout code.');
    if (!data.vertices || typeof data.vertices !== 'object' || Array.isArray(data.vertices)
        || !Array.isArray(data.fences)) throw new Error('The code needs vertices and a list of fences.');
    const vertices = new Map(Object.entries(data.vertices));
    const tuple = (value, size) => Array.isArray(value) && value.length === size && value.every(Number.isFinite);
    for (const [name, coordinate] of vertices) {
      if (!validName(name) || !tuple(coordinate, 2)) {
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
    checkPrecision(fences);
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
    fields.sort((a, b) => b.area - a.area);
    return { fields, outerBoundary };
  }

  function fenceFromEdge([start, end]) {
    return fromStart(start.x, start.y, Math.atan2(end.y - start.y, end.x - start.x));
  }

  const chooseRandom = items => items[Math.floor(Math.random() * items.length)];

  function along(a, b, fraction) {
    return { x: a.x + fraction * (b.x - a.x), y: a.y + fraction * (b.y - a.y) };
  }

  function smallLayout(count) {
    const a = { x: 0, y: 0 }, b = { x: 1, y: 0 };
    if (count === 3) {
      const c = { x: .5, y: Math.sqrt(3) / 2 };
      return [[a, b], [b, c], [c, a]].map(fenceFromEdge);
    }
    const angle = Math.PI * (.25 + .5 * Math.random());
    const d = { x: Math.cos(angle), y: Math.sin(angle) };
    const c = { x: 1 + d.x, y: d.y };
    return [[a, b], [b, c], [c, d], [d, a]].map(fenceFromEdge);
  }

  function turnLayout(fences) {
    const heading = 2 * Math.PI * Math.random();
    const xSign = Math.random() < .5 ? -1 : 1;
    const c = Math.cos(heading), s = Math.sin(heading);
    return fences.map(fence => ({
      ...fence,
      x: xSign * c * fence.x - s * fence.y,
      y: xSign * s * fence.x + c * fence.y,
      a: heading + (xSign < 0 ? Math.PI - fence.a : fence.a),
    }));
  }

  function unitEndsOnSide(start, a, b) {
    const span = distance(a, b);
    if (span < EPS) return [];
    const dx = (b.x - a.x) / span, dy = (b.y - a.y) / span;
    const x = start.x - a.x, y = start.y - a.y;
    const perpendicular = cross(dx, dy, x, y);
    if (Math.abs(perpendicular) > 1) return [];
    const center = dot(dx, dy, x, y);
    const reach = Math.sqrt(1 - perpendicular ** 2);
    return [center - reach, center + reach]
      .filter(t => t >= -EPS && t <= span + EPS)
      .map(t => along(a, b, Math.max(0, Math.min(1, t / span))));
  }

  function bendBetween(a, b, side) {
    const length = distance(a, b);
    if (length < EPS || length >= 2 - EPS) return null;
    const height = side * Math.sqrt(1 - length ** 2 / 4);
    return {
      x: (a.x + b.x) / 2 + height * (a.y - b.y) / length,
      y: (a.y + b.y) / 2 + height * (b.x - a.x) / length,
    };
  }

  function randomFencePath(path, addedCount) {
    const n = path.length;
    const i = Math.floor(Math.random() * n);
    const step = 1 + Math.floor(Math.random() * Math.min(5, n - 1));
    const j = (i + n + (Math.random() < .5 ? step : -step)) % n;
    const sample = k => along(path[k], path[(k + 1) % n], Math.random() < .2 ? 0 : .12 + .76 * Math.random());
    const start = sample(i);
    if (addedCount === 1) {
      const end = chooseRandom(unitEndsOnSide(start, path[j], path[(j + 1) % n]));
      return end ? [start, end] : null;
    }

    const end = sample(j);
    let elbow = start;
    if (addedCount === 3) {
      const heading = Math.atan2(end.y - start.y, end.x - start.x) + (Math.random() - .5) * Math.PI;
      elbow = { x: start.x + Math.cos(heading), y: start.y + Math.sin(heading) };
    }
    const bend = bendBetween(elbow, end, Math.random() < .5 ? -1 : 1);
    if (!bend) return null;
    return addedCount === 2 ? [start, bend, end] : [start, elbow, bend, end];
  }

  const pathEdges = path => path.slice(1).map((end, i) => [path[i], end]);

  function staysOutside(edge, { segments, fields }) {
    for (const segment of segments) {
      if (conflict(edge, segment)) return false;
      // Reject paths through old vertices so the interior of the edge stays in one region.
      for (const point of segment) {
        const { t, d } = project(point, edge);
        if (t > EPS && t < 1 - EPS && Math.abs(d) <= EPS) return false;
      }
    }
    const midpoint = along(edge[0], edge[1], .5);
    return !fields.some(field => inside(midpoint, field.path) && !field.holes.some(hole => inside(midpoint, hole.path)));
  }

  function tryGrowth(path, fences, before, minArea = .035) {
    if (!path) return null;
    const edges = pathEdges(path);
    if (!edges.every(edge => staysOutside(edge, before))) return null;
    const next = [...fences, ...edges.map(fenceFromEdge)];
    const report = analyse(next);
    if (!report.valid || report.fields.length <= before.fields.length) return null;
    const smallFields = fields => fields.filter(field => field.area < minArea).length;
    return smallFields(report.fields) <= smallFields(before.fields) ? { fences: next, report } : null;
  }

  function patchOnSide(a, b, count) {
    if (count === 2) {
      const bend = bendBetween(a, b, 1);
      return bend ? [a, bend, b] : null;
    }
    // An outer walk has the exterior on its left. Add a trapezoid with three unit sides.
    const length = distance(a, b);
    if (length < EPS) return null;
    const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length;
    const extension = (1 - length) / 2;
    const height = Math.sqrt(1 - extension ** 2);
    const p = { x: a.x - extension * dx - height * dy, y: a.y - extension * dy + height * dx };
    const q = { x: p.x + dx, y: p.y + dy };
    return [a, p, q, b];
  }

  function growAlongOuterSide(fences, report, count) {
    const path = report.outerBoundary[0].path;
    const angle = 2 * Math.PI * Math.random();
    for (let turn = 0; turn < 4; turn++) {
      const heading = angle + turn * Math.PI / 2;
      const x = Math.cos(heading), y = Math.sin(heading);
      const score = p => dot(x, y, p.x, p.y);
      const i = path.reduce((best, p, index) => score(p) > score(path[best]) ? index : best, 0);
      const corner = path[i];
      const previous = path[(i + path.length - 1) % path.length];
      const next = path[(i + 1) % path.length];
      for (const part of [.7, .45, .25, .12, .05]) {
        const sides = [[along(corner, previous, part), corner], [corner, along(corner, next, part)]];
        for (const [a, b] of sides) {
          const joined = tryGrowth(patchOnSide(a, b, count), fences, report, .01);
          if (joined) return joined;
        }
      }
    }
    return null;
  }

  function growOnClearSides(count) {
    // If the search runs out of room, a three-fence patch leaves a parallel free edge.
    // Add zero, one, or two two-fence caps at opposite ends to reach the exact count.
    const startCount = count === 5 ? 3 : 4;
    const fences = smallLayout(startCount);
    const { path } = analyse(fences).outerBoundary[0];
    const remaining = count - startCount;
    const caps = (2 * remaining) % 3;
    let front = path.slice(0, 2);
    function addPatch([start, end], size) {
      const a = along(start, end, .12 + .18 * Math.random());
      const b = along(start, end, .70 + .18 * Math.random());
      const patch = patchOnSide(a, b, size);
      fences.push(...pathEdges(patch).map(fenceFromEdge));
      return patch.slice(1, -1);
    }
    for (let left = remaining - 2 * caps; left > 0; left -= 3) front = addPatch(front, 3);
    if (caps > 0) addPatch(front, 2);
    if (caps === 2) addPatch(path.slice(2, 4), 2);
    return turnLayout(fences);
  }

  function fencePoses(fences) {
    return Float64Array.from(fences.flatMap(({ x, y, a }) => [x, y, a]));
  }

  function applyPoses(fences, values) {
    return fences.map((fence, i) => ({
      ...fence, x: values[3 * i], y: values[3 * i + 1], a: values[3 * i + 2],
    }));
  }

  async function randomLayout(count, isActive = () => true) {
    if (!Number.isSafeInteger(count) || count < 3 || count > 50 || !isActive()) return null;
    const fits = size => size === count || count - size >= 2;
    const initial = turnLayout(smallLayout(chooseRandom([3, 4].filter(fits))));
    let current = { fences: initial, report: analyse(initial) };
    if (!current.report.valid) return null;
    const pause = pauseForUI();
    while (current.fences.length < count) {
      const { fences, report } = current;
      const left = count - fences.length;
      const sizes = [1, 2, 2, 3].filter(size => size === left || left - size >= 2);
      let grown;
      for (let attempt = 0; attempt < 48 && !grown; attempt++) {
        await pause();
        if (!isActive()) return null;
        grown = tryGrowth(randomFencePath(report.outerBoundary[0].path, chooseRandom(sizes)), fences, report);
      }
      if (!grown) grown = growAlongOuterSide(fences, report, left === 3 ? 3 : 2);
      if (!grown) {
        const fallback = growOnClearSides(count);
        return isActive() && analyse(fallback).valid ? fallback : null;
      }
      current = grown;
    }
    return isActive() && current.report.valid ? current.fences : null;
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

  async function contactPlans(choices, fixed, gap, limit, pause) {
    const initial = { contacts: fixed, covered: new Set(), cost: 0 };
    for (const { p, q } of fixed) {
      initial.covered.add(p);
      if (q >= 0) initial.covered.add(q);
    }
    const completed = new Map();
    let beam = [initial];
    while (beam.length && completed.size < limit) {
      const wait = pause();
      if (wait) await wait;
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

  async function fitContacts(fences, contacts, pause, start = fences, cappedFields = []) {
    const original = fences.flatMap(({ x, y, a }) => [x, y, a]);
    const read = v => fences.map((fence, i) => ({ ...fence, x: v[3 * i], y: v[3 * i + 1], a: v[3 * i + 2] }));
    let values = start.flatMap(({ x, y, a }) => [x, y, a]);
    function residuals(vector, weight) {
      const segments = fences.map((_, i) =>
        endpoints({ x: vector[3 * i], y: vector[3 * i + 1], a: vector[3 * i + 2] }));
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
      for (const [i, value] of vector.entries()) {
        result.push((value - original[i]) * weight * (i % 3 === 2 ? .5 : 1));
      }
      return result;
    }
    const norm = array => array.reduce((sum, x) => sum + x * x, 0);
    for (const weight of [.035, .001, .000001]) {
      let damping = 1e-5;
      for (let iter = 0; iter < 23; iter++) {
        const r = residuals(values, weight);
        if (r.slice(0, r.length - values.length).every(x => Math.abs(x) < EPS / 25)) break;
        const columns = [];
        for (const [i, value] of values.entries()) {
          const step = 1e-5;
          values[i] = value + step;
          const forward = residuals(values, weight);
          values[i] = value - step;
          const backward = residuals(values, weight);
          values[i] = value;
          columns.push(forward.map((x, j) => (x - backward[j]) / (2 * step)));
          const wait = pause();
          if (wait) await wait;
        }
        const matrix = columns.map(() => new Float64Array(columns.length));
        for (const [i, column] of columns.entries()) {
          for (let j = 0; j < i; j++) {
            const product = innerProduct(column, columns[j]);
            matrix[i][j] = product;
            matrix[j][i] = product;
          }
          matrix[i][i] = innerProduct(column, column) + damping;
          const wait = pause();
          if (wait) await wait;
        }
        const delta = solveLinear(matrix, columns.map(column => -innerProduct(column, r)));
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

  async function closeGaps(fences, gap, pause = pauseForUI()) {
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
      const plans = await contactPlans(choices, fixed, gap, 18, pause);
      for (const { contacts, key } of plans) {
        if (attempted.has(key)) continue;
        attempted.add(key);
        let fitted = await fitContacts(fences, contacts, pause);
        let report = analyse(fitted);
        if (!report.conflicts.length && !report.unsupported.length && report.fields.some(f => f.area > 1 + AREA_EPS)) {
          sawOversize = true;
          fitted = await fitContacts(fences, contacts, pause, fitted, report.fields);
          report = analyse(fitted);
        }
        if (!report.valid) continue;
        const nearby = report.segments.flat().every((p, i) => distance(p, beforePoints[i]) <= 1.5 * gap);
        if (nearby) return { status: 'success', fences: fitted };
      }
    }
    return { status: sawOversize ? 'oversize' : 'noFit' };
  }

  function shapeKey({ fenceVertices, fields }) {
    function boundaryKey({ ids }) {
      // A directed edge occurs only once in a boundary walk, even at a cut vertex.
      let first = 0;
      for (let i = 1; i < ids.length; i++) {
        if (ids[i] < ids[first] || (ids[i] === ids[first]
          && ids[(i + 1) % ids.length] < ids[(first + 1) % ids.length])) first = i;
      }
      return ids.slice(first).concat(ids.slice(0, first)).join(',');
    }
    const fieldKeys = fields.map(field => [
      boundaryKey(field), ...field.holes.map(boundaryKey).sort(),
    ].join('|')).sort();
    return JSON.stringify([fenceVertices, fieldKeys]);
  }

  function optimizationModel({ fenceVertices, fields }) {
    const joints = [], throughContacts = [];
    for (const [i, path] of fenceVertices.entries()) {
      for (const [endpoint, vertex] of [[2 * i, path[0]], [2 * i + 1, path.at(-1)]]) {
        if (endpoint !== vertex) joints.push([endpoint, vertex]);
      }
      for (const vertex of path.slice(1, -1)) throughContacts.push([vertex, i]);
    }
    const boundaries = fields.map(field => [field.ids, ...field.holes.map(hole => hole.ids)]);

    return values => {
      const row = () => new Float64Array(values.length);
      const directions = fenceVertices.map((_, i) => ({
        x: Math.cos(values[3 * i + 2]), y: Math.sin(values[3 * i + 2]),
      }));
      const points = directions.flatMap(({ x, y }, i) => [
        { x: values[3 * i] - x / 2, y: values[3 * i + 1] - y / 2 },
        { x: values[3 * i] + x / 2, y: values[3 * i + 1] + y / 2 },
      ]);
      function addEndpointGradient(gradient, endpoint, dx, dy) {
        const fence = endpoint >> 1;
        const direction = directions[fence];
        const side = endpoint % 2 ? .5 : -.5;
        gradient[3 * fence] += dx;
        gradient[3 * fence + 1] += dy;
        gradient[3 * fence + 2] += side * cross(direction.x, direction.y, dx, dy);
      }

      const constraints = [];
      for (const [p, q] of joints) {
        const x = row(), y = row();
        addEndpointGradient(x, p, 1, 0);
        addEndpointGradient(x, q, -1, 0);
        addEndpointGradient(y, p, 0, 1);
        addEndpointGradient(y, q, 0, -1);
        constraints.push(
          { value: points[p].x - points[q].x, gradient: x },
          { value: points[p].y - points[q].y, gradient: y },
        );
      }
      for (const [p, fence] of throughContacts) {
        const i = 3 * fence;
        const { x, y } = directions[fence];
        const dx = points[p].x - values[i], dy = points[p].y - values[i + 1];
        const gradient = row();
        addEndpointGradient(gradient, p, -y, x);
        gradient[i] += y;
        gradient[i + 1] -= x;
        gradient[i + 2] -= dot(x, y, dx, dy);
        constraints.push({ value: cross(x, y, dx, dy), gradient });
      }

      const areas = boundaries.map(walks => {
        let value = 0;
        const gradient = row();
        for (const ids of walks) {
          const path = ids.map(id => points[id]);
          value += polygonArea(path); // Hole walks are oriented in the opposite direction.
          for (const [i, vertex] of ids.entries()) {
            const p = path[(i + path.length - 1) % path.length], q = path[(i + 1) % path.length];
            addEndpointGradient(gradient, vertex, (q.y - p.y) / 2, (p.x - q.x) / 2);
          }
        }
        return { value, gradient };
      });
      return { constraints, areas };
    };
  }

  function innerProduct(a, b) {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
  }

  function addScaled(target, source, scale) {
    for (let i = 0; i < target.length; i++) target[i] += source[i] * scale;
  }

  function improvingDirection({ constraints, areas }, size) {
    // Remove directions that would break a contact to first order.
    const normals = [];
    function tangent(gradient) {
      const vector = gradient.slice();
      for (const normal of normals) addScaled(vector, normal, -innerProduct(normal, vector));
      return vector;
    }
    for (const { gradient } of constraints) {
      const normal = tangent(tangent(gradient));
      const length = Math.sqrt(innerProduct(normal, normal));
      if (length > 1e-8) normals.push(normal.map(x => x / length));
    }
    const totalGradient = new Float64Array(size);
    for (const { gradient } of areas) addScaled(totalGradient, gradient, 1);
    const direction = tangent(totalGradient);

    // At a full field, only discard the part of the direction that would enlarge it.
    // Iterating the nonnegative multipliers handles several caps on shared fences.
    const caps = areas.filter(({ value }) => value >= 1 - 1e-7).map(({ gradient }) => {
      const normal = tangent(gradient);
      return { normal, size: innerProduct(normal, normal), multiplier: 0 };
    }).filter(cap => cap.size > 1e-14);
    for (let sweep = 0; sweep < 16; sweep++) {
      let change = 0;
      for (const cap of caps) {
        const next = Math.max(0, cap.multiplier + innerProduct(direction, cap.normal) / cap.size);
        const delta = next - cap.multiplier;
        addScaled(direction, cap.normal, -delta);
        cap.multiplier = next;
        change = Math.max(change, Math.abs(delta));
      }
      if (change < 1e-9) break;
    }
    return direction;
  }

  async function restoreConstraints(start, model, pause) {
    const values = start.slice();
    // Correct the trial with damped least squares in the space of the constraint rows.
    for (let iteration = 0; iteration < 10; iteration++) {
      const { constraints, areas } = model(values);
      for (const { value, gradient } of areas) {
        if (value > 1) constraints.push({ value: value - 1, gradient });
      }
      if (constraints.every(({ value }) => Math.abs(value) < 1e-9)) return values;
      const matrix = constraints.map(({ gradient: a }, i) =>
        constraints.map(({ gradient: b }, j) => innerProduct(a, b) + (i === j ? 1e-8 : 0)));
      const weights = solveLinear(matrix, constraints.map(({ value }) => -value));
      if (!weights.every(Number.isFinite)) break;
      for (const [i, { gradient }] of constraints.entries()) addScaled(values, gradient, weights[i]);
      await pause();
    }
    return null;
  }

  function pauseForUI() {
    let lastPause = performance.now();
    return () => {
      if (performance.now() - lastPause < 16) return null;
      return new Promise(resolve => setTimeout(() => {
        lastPause = performance.now();
        resolve();
      }, 0));
    };
  }

  async function optimizeLayout(fences, before = analyse(fences)) {
    if (!before.valid) return { status: 'invalid' };
    const minGain = 1e-6;
    if (before.fields.length - before.total < minGain) return { status: 'unchanged' };

    const originalPoints = before.segments.flat();
    const shape = shapeKey(before);
    const model = optimizationModel(before);
    let values = fencePoses(fences);
    let bestFences = fences, bestArea = before.total;
    const pause = pauseForUI();

    for (let iteration = 0; iteration < 12; iteration++) {
      const direction = improvingDirection(model(values), values.length);
      let speed = 0;
      for (let i = 0; i < direction.length; i += 3) {
        speed = Math.max(speed, Math.hypot(direction[i], direction[i + 1]) + Math.abs(direction[i + 2]) / 2);
      }
      if (!(speed > 1e-7)) break;

      let improved = false;
      for (let step = .07; step >= .00025; step /= 2) {
        await pause();
        const trial = await restoreConstraints(
          values.map((value, i) => value + step * direction[i] / speed), model, pause,
        );
        if (!trial) continue;
        const candidate = applyPoses(fences, trial);
        const nearby = candidate.flatMap(endpoints).every((point, i) => distance(point, originalPoints[i]) <= .1);
        if (!nearby) continue;
        const report = analyse(candidate);
        if (!report.valid || report.total <= bestArea + 1e-8 || shapeKey(report) !== shape) continue;
        values = trial;
        bestFences = candidate;
        bestArea = report.total;
        improved = true;
        break;
      }
      if (!improved) break;
    }
    const gain = bestArea - before.total;
    return gain >= minGain ? { status: 'success', fences: bestFences, gain } : { status: 'unchanged' };
  }

  return {
    analyse, closeGaps, optimizeLayout, randomLayout, endpoints, fromStart, inside, distance, project, exportLayout, readLayout,
    importLayout: code => readLayout(code).fences,
    AREA_EPS,
  };
})();

if (typeof module !== 'undefined') module.exports = FenceGeometry;

// The site reuses this file in a worker so the slower gap search stays off the UI thread.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data: { fences, gap } }) => {
    try {
      const result = await FenceGeometry.closeGaps(fences, gap, () => null);
      self.postMessage({ result });
    } catch (error) {
      self.postMessage({ error: String(error) });
    }
  };
}
