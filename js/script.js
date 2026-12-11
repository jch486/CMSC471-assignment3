const DISTRICT_COLORS = [
  null,
  '#3b82f6',
  '#06b6d4',
  '#8b5cf6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#6366f1'
];

const state = {
  dataset: null,
  precincts: [],
  assignments: [],
  activePreset: 'fair',
  activeBrush: 1,
  isPainting: false,
  hoveredPrecinctId: null
};

function checkContiguous(memberIds) {
  if (memberIds.length === 0) return false;
  const set = new Set(memberIds);
  const visited = new Set([memberIds[0]]);
  const queue = [memberIds[0]];

  while (queue.length > 0) {
    const cur = queue.shift();
    for (const nid of state.precincts[cur].neighbors) {
      if (set.has(nid) && !visited.has(nid)) {
        visited.add(nid);
        queue.push(nid);
      }
    }
  }
  return visited.size === memberIds.length;
}

function computeDistrictStats() {
  const { districts } = state.dataset.meta;
  const stats = [];

  for (let d = 1; d <= districts; d++) {
    const members = [];
    let pop = 0;
    let blue = 0;
    let red = 0;
    let area = 0;
    let cxSum = 0;
    let cySum = 0;

    state.precincts.forEach((p, idx) => {
      if (state.assignments[idx] !== d) return;
      members.push(idx);
      pop += p.pop;
      blue += p.blue;
      red += p.red;
      area += p.area;
      cxSum += p.centroid[0];
      cySum += p.centroid[1];
    });

    stats.push({
      district: d,
      count: members.length,
      pop,
      blue,
      red,
      area,
      perimeter: 0,
      bluePct: 0,
      redPct: 0,
      winner: blue >= red ? 'Blue' : 'Red',
      margin: 0,
      pp: 0,
      contiguous: checkContiguous(members),
      center: members.length > 0 ? [cxSum / members.length, cySum / members.length] : null
    });
  }

  state.dataset.borders.forEach((border) => {
    const da = state.assignments[border.a];
    if (border.b === -1) {
      stats[da - 1].perimeter += border.len;
    } else {
      const db = state.assignments[border.b];
      if (da !== db) {
        stats[da - 1].perimeter += border.len;
        stats[db - 1].perimeter += border.len;
      }
    }
  });

  stats.forEach((ds) => {
    const totalVotes = ds.blue + ds.red;
    ds.bluePct = totalVotes > 0 ? (ds.blue / totalVotes) * 100 : 0;
    ds.redPct = totalVotes > 0 ? (ds.red / totalVotes) * 100 : 0;
    ds.margin = Math.abs(ds.bluePct - ds.redPct);
    ds.pp = ds.perimeter > 0 ? (4 * Math.PI * ds.area) / (ds.perimeter * ds.perimeter) : 0;
  });

  return stats;
}

function getPrecinctFill(p, districtId) {
  const share = p.blue / (p.blue + p.red);
  const strength = Math.min(1, Math.abs(share - 0.5) * 2.4);
  const alpha = (0.18 + strength * 0.52).toFixed(2);
  const partyTint = share >= 0.5 ? `rgba(37, 99, 235, ${alpha})` : `rgba(220, 38, 38, ${alpha})`;
  return { partyTint, districtColor: DISTRICT_COLORS[districtId] };
}

function renderBrushes() {
  const container = document.getElementById('brush-buttons');
  container.innerHTML = '';

  for (let d = 1; d <= state.dataset.meta.districts; d++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `brush-btn${state.activeBrush === d ? ' active' : ''}`;
    btn.innerHTML = `<span class="brush-dot" style="background:${DISTRICT_COLORS[d]}"></span>D${d}`;
    btn.addEventListener('click', () => {
      state.activeBrush = d;
      renderBrushes();
    });
    container.appendChild(btn);
  }
}

function renderMap(districtStats) {
  const svg = document.getElementById('map-svg');
  const ns = 'http://www.w3.org/2000/svg';
  svg.innerHTML = '';

  const polyGroup = document.createElementNS(ns, 'g');
  const borderGroup = document.createElementNS(ns, 'g');
  const labelGroup = document.createElementNS(ns, 'g');

  state.precincts.forEach((p, idx) => {
    const dId = state.assignments[idx];
    const { partyTint } = getPrecinctFill(p, dId);

    p.rings.forEach((ring) => {
      const poly = document.createElementNS(ns, 'polygon');
      poly.setAttribute('points', ring.map(([x, y]) => `${x},${y}`).join(' '));
      poly.setAttribute('fill', partyTint);
      poly.setAttribute('stroke', '#ffffff');
      poly.setAttribute('stroke-width', '0.8');
      poly.setAttribute('class', 'precinct-poly');
      poly.dataset.id = String(idx);

      poly.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        state.isPainting = true;
        paintPrecinct(idx);
      });

      poly.addEventListener('pointerenter', () => {
        state.hoveredPrecinctId = idx;
        if (state.isPainting) {
          paintPrecinct(idx);
        } else {
          renderInspector(computeDistrictStats());
        }
      });

      polyGroup.appendChild(poly);
    });
  });

  state.dataset.borders.forEach((border) => {
    const isOuter = border.b === -1;
    const isDistrictEdge = isOuter || state.assignments[border.a] !== state.assignments[border.b];
    if (!isDistrictEdge) return;

    border.lines.forEach((line) => {
      const polyline = document.createElementNS(ns, 'polyline');
      polyline.setAttribute('points', line.map(([x, y]) => `${x},${y}`).join(' '));
      polyline.setAttribute('class', 'district-border');
      borderGroup.appendChild(polyline);
    });
  });

  districtStats.forEach((ds) => {
    if (ds.center) {
      const text = document.createElementNS(ns, 'text');
      text.setAttribute('x', ds.center[0].toFixed(1));
      text.setAttribute('y', ds.center[1].toFixed(1));
      text.setAttribute('class', 'district-label');
      text.textContent = `D${ds.district}`;
      labelGroup.appendChild(text);
    }
  });

  svg.appendChild(polyGroup);
  svg.appendChild(borderGroup);
  svg.appendChild(labelGroup);
}

function renderSummary(districtStats) {
  const blueSeats = districtStats.filter((d) => d.count > 0 && d.winner === 'Blue').length;
  const redSeats = districtStats.filter((d) => d.count > 0 && d.winner === 'Red').length;
  const totalSeats = blueSeats + redSeats || 1;

  document.getElementById('seat-blue-count').textContent = String(blueSeats);
  document.getElementById('seat-red-count').textContent = String(redSeats);
  document.getElementById('seat-bar-blue').style.width = `${(blueSeats / totalSeats) * 100}%`;
  document.getElementById('seat-bar-red').style.width = `${(redSeats / totalSeats) * 100}%`;

  const totalBlue = state.precincts.reduce((acc, p) => acc + p.blue, 0);
  const totalRed = state.precincts.reduce((acc, p) => acc + p.red, 0);
  const bluePct = (totalBlue / (totalBlue + totalRed)) * 100;
  const redPct = 100 - bluePct;

  document.getElementById('vote-blue-pct').textContent = `${bluePct.toFixed(1)}%`;
  document.getElementById('vote-red-pct').textContent = `${redPct.toFixed(1)}%`;
  document.getElementById('vote-bar-blue').style.width = `${bluePct}%`;
  document.getElementById('vote-bar-red').style.width = `${redPct}%`;
}

function renderInspector(districtStats) {
  const emptyEl = document.getElementById('inspector-empty');
  const contentEl = document.getElementById('inspector-content');

  if (state.hoveredPrecinctId === null) {
    emptyEl.classList.remove('hidden');
    contentEl.classList.add('hidden');
    return;
  }

  emptyEl.classList.add('hidden');
  contentEl.classList.remove('hidden');

  const p = state.precincts[state.hoveredPrecinctId];
  const dId = state.assignments[state.hoveredPrecinctId];
  const ds = districtStats[dId - 1];
  const pTotal = p.blue + p.red;
  const pBluePct = pTotal > 0 ? (p.blue / pTotal) * 100 : 0;
  const pRedPct = 100 - pBluePct;

  document.getElementById('insp-precinct-name').textContent = p.name;
  document.getElementById('insp-precinct-meta').textContent = `GEOID ${p.code}`;
  document.getElementById('insp-precinct-pop').textContent = p.pop.toLocaleString();
  document.getElementById('insp-precinct-blue').textContent = `Blue ${pBluePct.toFixed(1)}% (${p.blue.toLocaleString()})`;
  document.getElementById('insp-precinct-red').textContent = `Red ${pRedPct.toFixed(1)}% (${p.red.toLocaleString()})`;
  document.getElementById('insp-precinct-bar-blue').style.width = `${pBluePct}%`;

  const badge = document.getElementById('insp-district-badge');
  badge.style.backgroundColor = `${DISTRICT_COLORS[dId]}22`;
  badge.style.color = '#0f172a';
  badge.innerHTML = `<span class="brush-dot" style="background:${DISTRICT_COLORS[dId]}"></span>District ${dId}`;

  const winnerEl = document.getElementById('insp-district-winner');
  winnerEl.textContent = `${ds.winner} +${ds.margin.toFixed(1)}%`;
  winnerEl.className = `font-mono text-xs font-semibold ${ds.winner === 'Blue' ? 'text-blue-600' : 'text-red-600'}`;

  document.getElementById('insp-district-count').textContent = `${ds.count} counties`;
  document.getElementById('insp-district-pop').textContent = ds.pop.toLocaleString();
  document.getElementById('insp-district-pp').textContent = ds.pp.toFixed(2);

  const contigEl = document.getElementById('insp-district-contig');
  contigEl.textContent = ds.contiguous ? 'Yes' : 'Split';
  contigEl.className = `mt-0.5 font-mono text-sm font-semibold ${ds.contiguous ? 'text-emerald-600' : 'text-amber-600'}`;

  document.getElementById('insp-district-blue').textContent = `Blue: ${ds.blue.toLocaleString()} (${ds.bluePct.toFixed(1)}%)`;
  document.getElementById('insp-district-red').textContent = `Red: ${ds.red.toLocaleString()} (${ds.redPct.toFixed(1)}%)`;
}

function renderDataAndGeometry(districtStats) {
  const valid = districtStats.filter((d) => d.count > 0);
  const avgPP = valid.reduce((acc, d) => acc + d.pp, 0) / (valid.length || 1);
  const totalPop = state.precincts.reduce((acc, p) => acc + p.pop, 0);
  const idealPop = totalPop / state.dataset.meta.districts;
  const maxDev = Math.max(...districtStats.map((d) => (Math.abs(d.pop - idealPop) / idealPop) * 100));

  document.getElementById('avg-compactness').textContent = avgPP.toFixed(2);
  document.getElementById('pop-deviation').textContent = `±${maxDev.toFixed(1)}%`;

  const tbody = document.getElementById('geometry-table-body');
  tbody.innerHTML = '';

  districtStats.forEach((ds) => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-50';
    tr.innerHTML = `
      <td class="py-2.5 pr-4 font-semibold">
        <span class="inline-flex items-center gap-1.5">
          <span class="brush-dot" style="background:${DISTRICT_COLORS[ds.district]}"></span>D${ds.district}
        </span>
      </td>
      <td class="px-3 py-2.5">${ds.count}</td>
      <td class="px-3 py-2.5">${ds.pop.toLocaleString()}</td>
      <td class="px-3 py-2.5 text-blue-600">${ds.bluePct.toFixed(1)}%</td>
      <td class="px-3 py-2.5 text-red-600">${ds.redPct.toFixed(1)}%</td>
      <td class="px-3 py-2.5 font-semibold ${ds.winner === 'Blue' ? 'text-blue-600' : 'text-red-600'}">${ds.winner}</td>
      <td class="px-3 py-2.5">+${ds.margin.toFixed(1)}%</td>
      <td class="px-3 py-2.5">${ds.pp.toFixed(2)}</td>
      <td class="py-2.5 pl-3 ${ds.contiguous ? 'text-emerald-600' : 'text-amber-600'}">${ds.contiguous ? 'Yes' : 'Split'}</td>
    `;
    tbody.appendChild(tr);
  });
}

function renderAll() {
  const districtStats = computeDistrictStats();
  renderSummary(districtStats);
  renderMap(districtStats);
  renderInspector(districtStats);
  renderDataAndGeometry(districtStats);
}

function paintPrecinct(id) {
  if (state.assignments[id] === state.activeBrush) return;
  state.assignments[id] = state.activeBrush;
  state.activePreset = null;
  renderAll();
}

function applyPreset(name) {
  state.activePreset = name;
  state.assignments = [...state.dataset.presets[name].assignments];
  renderAll();
}

function setupEvents() {
  window.addEventListener('pointerup', () => {
    state.isPainting = false;
  });

  document.getElementById('btn-reset').addEventListener('click', () => {
    applyPreset('enacted');
  });
}

async function init() {
  try {
    const res = await fetch('data/precincts.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.dataset = await res.json();
    state.precincts = state.dataset.units;

    const svg = document.getElementById('map-svg');
    svg.setAttribute('viewBox', state.dataset.meta.viewBox.join(' '));

    renderBrushes();
    setupEvents();
    applyPreset('enacted');
  } catch (err) {
    console.error(err);
    document.getElementById('load-error').classList.remove('hidden');
  }
}

document.addEventListener('DOMContentLoaded', init);