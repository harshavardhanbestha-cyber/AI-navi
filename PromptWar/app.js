async function geocodeAddress(address, apiKey) {
  "use strict";
  try {
    const encoded = encodeURIComponent(address);
    const geocodeUrl = `https://api.openrouteservice.org/geocode/search?text=${encoded}`;
    const geocodeResponse = await fetch(geocodeUrl, {
      headers: { 'Authorization': apiKey }
    });
    const data = await geocodeResponse.json();
    if (data.features && data.features.length > 0) {
      const [lng, lat] = data.features[0].geometry.coordinates;
      return { lat, lng };
    }
    throw new Error(`No results found for "${address}"`);
  } catch (err) {
    throw new Error(`Geocoding error for "${address}": ${err.message}`);
  }
}

async function analyzeRoutes() {
  const btn = document.getElementById('analyzeBtn');
  const btnText = btn.querySelector('.btn-text');
  const btnLoader = btn.querySelector('.btn-loader');
  const errorBox = document.getElementById('errorBox');
  const results = document.getElementById('results');

  const apiKey = document.getElementById('apiKey').value.trim();
  const startLocation = document.getElementById('startLocation').value.trim();
  const endLocation = document.getElementById('endLocation').value.trim();

  // Basic validation
  if (!startLocation || !endLocation) {
    showError('Please fill in both start location and destination.');
    return;
  }

  // UI loading state
  btn.disabled = true;
  btnText.style.display = 'none';
  btnLoader.style.display = 'inline';
  errorBox.style.display = 'none';
  results.style.display = 'none';

  const startTime = performance.now();

  try {
    // Geocode addresses
    const start = await geocodeAddress(startLocation, apiKey);
    const end = await geocodeAddress(endLocation, apiKey);

    const response = await fetch('/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        start,
        end
      })
    });

    const data = await response.json();

    if (!response.ok) {
      showError(data.error || 'An unexpected error occurred.');
      return;
    }

    const elapsed = ((performance.now() - startTime) / 1000).toFixed(2);
    renderResults(data.routes, elapsed);

  } catch (err) {
    showError('Network error: ' + err.message);
  } finally {
    btn.disabled = false;
    btnText.style.display = 'inline';
    btnLoader.style.display = 'none';
  }
}

function showError(msg) {
  const box = document.getElementById('errorBox');
  box.textContent = '⚠ ' + msg;
  box.style.display = 'block';
}

function renderResults(routes, elapsed) {
  const results = document.getElementById('results');
  const grid    = document.getElementById('routeCards');
  const meta    = document.getElementById('resultsTime');

  meta.textContent = `Analyzed in ${elapsed}s · ${routes.length} route${routes.length > 1 ? 's' : ''} found`;
  grid.innerHTML = '';

  routes.forEach((route, idx) => {
    const card = buildCard(route, idx);
    grid.appendChild(card);
  });

  results.style.display = 'block';
  results.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // Animate risk bars after a short delay
  setTimeout(() => {
    document.querySelectorAll('.risk-bar-fill').forEach(bar => {
      const pct = parseFloat(bar.dataset.pct);
      bar.style.width = Math.min(pct, 100) + '%';
    });
  }, 100);
}

function buildCard(route, idx) {
  const isRec = !!route.recommended;
  const label = route.label;

  const card = document.createElement('div');
  card.className = `route-card ${isRec ? 'recommended' : label.toLowerCase()}`;

  const badgesHtml = `
    <div class="badges">
      ${isRec ? '<span class="badge-recommended">✦ Recommended</span>' : ''}
      <span class="badge-label badge-${label}">${label}</span>
    </div>`;

  const riskColor = label === 'Safe' ? 'var(--safe)' : label === 'Moderate' ? 'var(--moderate)' : 'var(--risky)';

  const reasonsHtml = route.reasons
    .map(r => `<li>${r}</li>`)
    .join('');

  card.innerHTML = `
    <div class="card-header">
      <span class="route-num">Route ${String(idx + 1).padStart(2, '0')}</span>
      ${badgesHtml}
    </div>

    <div class="stats-row">
      <div class="stat">
        <span class="stat-label">Distance</span>
        <span class="stat-value">${route.distance_km}<span class="stat-unit"> km</span></span>
      </div>
      <div class="stat">
        <span class="stat-label">Duration</span>
        <span class="stat-value">${route.duration_min}<span class="stat-unit"> min</span></span>
      </div>
      <div class="stat">
        <span class="stat-label">Risk</span>
        <span class="stat-value" style="color:${riskColor}">${route.risk_pct}<span class="stat-unit">%</span></span>
      </div>
    </div>

    <div class="risk-bar-wrap">
      <div class="risk-bar-label">Risk Level</div>
      <div class="risk-bar-track">
        <div class="risk-bar-fill fill-${label}" data-pct="${route.risk_pct}" style="width:0%"></div>
      </div>
    </div>

    <div class="reasons-label">Why this score?</div>
    <ul class="reasons-list">${reasonsHtml}</ul>
  `;

  return card;
}

// Allow Enter key to trigger search
document.addEventListener('keydown', e => {
  if (e.key === 'Enter') analyzeRoutes();
});
