'use strict';

const state = {
    loaded: false,
    source: null,
    count: 0,
    dashboard: null,
    alerts: [],
    abcXyz: [],
    suppliers: [],
    rawRows: null,
    stockFilter: 'ALL',
    abcFilter: 'ALL',
    abcSearch: '',
    alertLevel: 'ALL',
    alertSearch: '',
    simInitialized: false,
};

const PAGE_META = {
    welcome: {
        title: 'Bienvenue',
        subtitle: "Importez vos données pour activer l'analyse complète de votre inventaire",
    },
    dashboard: {
        title: 'Tableau de bord',
        subtitle: 'Vue exécutive de la santé du stock, KPIs clés et alertes prioritaires',
    },
    'abc-xyz': {
        title: 'Matrice ABC-XYZ',
        subtitle: 'Segmentation du portefeuille par valeur consommée et stabilité de la demande',
    },
    alerts: {
        title: 'Alertes & Réapprovisionnement',
        subtitle: 'Suivi exhaustif des risques de rupture et quantités économiques suggérées',
    },
    suppliers: {
        title: 'Performance Fournisseurs',
        subtitle: 'Évaluation multi-critères : délai (40%), conformité (30%), régularité (30%)',
    },
    simulator: {
        title: 'Simulateur What-If',
        subtitle: "Mesurez l'impact financier de vos hypothèses de service, délai et demande",
    },
};

const SIM_PRESETS = {
    baseline: { service: 95, lead: 0, demand: 0, shortage: 2 },
    service98: { service: 98, lead: 0, demand: 0, shortage: 3 },
    crisis: { service: 95, lead: 10, demand: 0, shortage: 2.5 },
    surge: { service: 96, lead: 0, demand: 30, shortage: 2 },
};

document.addEventListener('DOMContentLoaded', () => {
    bindNavigation();
    bindUploadAndDemo();
    bindSchemaToggle();
    bindFiltersAndSearch();
    bindSimulatorControls();
    bindModal();
    updateStatus(false);
});

/* ==================== Bindings ==================== */
function bindNavigation() {
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const menuToggle = document.getElementById('menu-toggle');

    const closeDrawer = () => {
        sidebar.classList.remove('open');
        backdrop.classList.remove('open');
    };

    if (menuToggle) {
        menuToggle.addEventListener('click', () => {
            sidebar.classList.toggle('open');
            backdrop.classList.toggle('open');
        });
    }
    if (backdrop) backdrop.addEventListener('click', closeDrawer);

    document.getElementById('logo-link').addEventListener('click', (e) => {
        e.preventDefault();
        closeDrawer();
        showSection(state.loaded ? 'dashboard' : 'welcome');
        if (state.loaded) renderDashboard();
    });

    document.querySelectorAll('.nav-item').forEach((item) => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            if (!state.loaded) return;
            const target = item.dataset.target;
            closeDrawer();
            showSection(target);
            activateSection(target);
        });
    });

    const gotoAlerts = document.getElementById('goto-all-alerts-btn');
    if (gotoAlerts) {
        gotoAlerts.addEventListener('click', () => {
            if (!state.loaded) return;
            showSection('alerts');
            activateSection('alerts');
        });
    }
}

function bindUploadAndDemo() {
    const fileInput = document.getElementById('file-upload');
    const triggerUpload = () => fileInput.click();

    ['sidebar-upload-btn', 'welcome-upload-btn'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', triggerUpload);
    });

    fileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) uploadFile(file);
        fileInput.value = '';
    });

    // Drag & Drop zone
    const dropzone = document.getElementById('dropzone');
    if (dropzone) {
        dropzone.addEventListener('click', triggerUpload);
        dropzone.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                triggerUpload();
            }
        });
        ['dragenter', 'dragover'].forEach((evt) => {
            dropzone.addEventListener(evt, (e) => {
                e.preventDefault();
                dropzone.classList.add('dragover');
            });
        });
        ['dragleave', 'drop'].forEach((evt) => {
            dropzone.addEventListener(evt, (e) => {
                e.preventDefault();
                dropzone.classList.remove('dragover');
            });
        });
        dropzone.addEventListener('drop', (e) => {
            const file = e.dataTransfer?.files?.[0];
            if (file) uploadFile(file);
        });
    }

    ['load-demo-btn', 'header-demo-btn'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', loadDemoData);
    });

    const resetBtn = document.getElementById('reset-btn');
    if (resetBtn) resetBtn.addEventListener('click', resetAllData);

    const exportBtn = document.getElementById('export-alerts-btn');
    if (exportBtn) exportBtn.addEventListener('click', exportAlertsCsv);
}

function bindSchemaToggle() {
    const btn = document.getElementById('toggle-schema-btn');
    const body = document.getElementById('schema-body');
    if (!btn || !body) return;
    btn.addEventListener('click', () => {
        const hidden = body.classList.toggle('hidden');
        btn.innerHTML = hidden
            ? '<i class="fas fa-chevron-down"></i> <span>Afficher</span>'
            : '<i class="fas fa-chevron-up"></i> <span>Masquer</span>';
    });
}

function bindFiltersAndSearch() {
    // Stock chart filter pills
    document.querySelectorAll('#stock-filter-pills .pill').forEach((btn) => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#stock-filter-pills .pill').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            state.stockFilter = btn.dataset.filter;
            if (state.dashboard) renderStockChart(state.dashboard.chart_data);
        });
    });

    // ABC filter pills
    document.querySelectorAll('#abc-filter-pills .pill').forEach((btn) => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#abc-filter-pills .pill').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            state.abcFilter = btn.dataset.filter;
            renderAbcDetailTable();
        });
    });

    const abcSearch = document.getElementById('abc-search');
    if (abcSearch) {
        abcSearch.addEventListener('input', (e) => {
            state.abcSearch = e.target.value.trim().toLowerCase();
            renderAbcDetailTable();
        });
    }

    // Alert summary level chips
    document.querySelectorAll('#alerts-summary-strip .summary-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
            document.querySelectorAll('#alerts-summary-strip .summary-chip').forEach((c) => c.classList.remove('active'));
            chip.classList.add('active');
            state.alertLevel = chip.dataset.level;
            renderFullAlertsTable();
        });
    });

    const alertsSearch = document.getElementById('alerts-search');
    if (alertsSearch) {
        alertsSearch.addEventListener('input', (e) => {
            state.alertSearch = e.target.value.trim().toLowerCase();
            renderFullAlertsTable();
        });
    }
}

function bindSimulatorControls() {
    const syncLabel = (id) => {
        const input = document.getElementById(`sim-${id}`);
        const val = document.getElementById(`sim-${id}-val`);
        if (!input || !val) return;
        const num = parseFloat(input.value);
        if (id === 'service') val.textContent = `${num}%`;
        else if (id === 'lead') val.textContent = `${num >= 0 ? '+' : ''}${num}j`;
        else if (id === 'demand') val.textContent = `${num >= 0 ? '+' : ''}${num}%`;
        else if (id === 'shortage') val.textContent = `${num.toFixed(1)}x`;
    };

    ['service', 'lead', 'demand', 'shortage'].forEach((id) => {
        const input = document.getElementById(`sim-${id}`);
        if (input) input.addEventListener('input', () => syncLabel(id));
        syncLabel(id);
    });

    document.querySelectorAll('.preset-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
            const p = SIM_PRESETS[chip.dataset.preset];
            if (!p) return;
            document.getElementById('sim-service').value = p.service;
            document.getElementById('sim-lead').value = p.lead;
            document.getElementById('sim-demand').value = p.demand;
            document.getElementById('sim-shortage').value = p.shortage;
            ['service', 'lead', 'demand', 'shortage'].forEach(syncLabel);
            runSimulation();
        });
    });

    const runBtn = document.getElementById('run-sim-btn');
    if (runBtn) runBtn.addEventListener('click', runSimulation);
}

function bindModal() {
    const modal = document.getElementById('alert-modal');
    const close = () => modal.classList.add('hidden');
    document.getElementById('modal-close').addEventListener('click', close);
    document.getElementById('modal-close-btn').addEventListener('click', close);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') close();
    });
}

/* ==================== Data Actions ==================== */
async function uploadFile(file) {
    const ext = file.name.toLowerCase();
    if (!ext.endsWith('.xlsx') && !ext.endsWith('.xls') && !ext.endsWith('.csv')) {
        showToast('Format non supporté. Utilisez .xlsx, .xls ou .csv.', 'error');
        return;
    }

    const formData = new FormData();
    formData.append('file', file);

    showLoader(true, `Import de ${file.name}...`);
    try {
        const res = await fetch('/api/upload', { method: 'POST', body: formData });
        const data = await res.json();
        if (!res.ok || data.error) {
            showToast(data.error || "Échec de l'import du fichier.", 'error');
            return;
        }
        applyBundle(data);
        const warnings = data.rapport?.avertissements?.length || 0;
        showToast(
            `${data.count} articles analysés${warnings ? ` (${warnings} avertissement(s))` : ''}.`,
            'success'
        );
    } catch (err) {
        console.error(err);
        showToast('Erreur réseau lors de l\'import.', 'error');
    } finally {
        showLoader(false);
    }
}

async function loadDemoData() {
    showLoader(true, 'Chargement des données de démonstration...');
    try {
        const res = await fetch('/api/load_demo', { method: 'POST' });
        const data = await res.json();
        if (!res.ok || data.error) {
            showToast(data.error || 'Impossible de charger les données de démo.', 'error');
            return;
        }
        applyBundle(data);
        showToast(`Jeu de démonstration chargé (${data.count} articles).`, 'success');
    } catch (err) {
        console.error(err);
        showToast('Erreur lors du chargement des données de démo.', 'error');
    } finally {
        showLoader(false);
    }
}

async function resetAllData() {
    try {
        await fetch('/api/reset', { method: 'POST' });
    } catch (_) {
        // Ignore network errors on reset
    }
    state.loaded = false;
    state.source = null;
    state.count = 0;
    state.dashboard = null;
    state.alerts = [];
    state.abcXyz = [];
    state.suppliers = [];
    state.rawRows = null;
    state.simInitialized = false;

    document.getElementById('main-nav').classList.add('disabled');
    document.getElementById('reset-btn').classList.add('hidden');
    document.getElementById('header-demo-btn').classList.remove('hidden');
    document.getElementById('nav-alerts-badge').classList.add('hidden');

    updateStatus(false);
    showSection('welcome');
    showToast('Données réinitialisées.', 'info');
}

function applyBundle(bundle) {
    state.loaded = true;
    state.source = bundle.source || 'demo';
    state.count = bundle.count || 0;
    state.dashboard = bundle.dashboard;
    state.alerts = bundle.alerts || [];
    state.abcXyz = bundle.abc_xyz || [];
    state.suppliers = bundle.suppliers || [];
    state.rawRows = bundle.raw_rows || null;
    state.simInitialized = false;

    document.getElementById('main-nav').classList.remove('disabled');
    document.getElementById('reset-btn').classList.remove('hidden');
    document.getElementById('header-demo-btn').classList.add('hidden');

    const critCount = state.alerts.filter((a) => a.niveau === 'CRITIQUE').length;
    const badge = document.getElementById('nav-alerts-badge');
    if (critCount > 0) {
        badge.textContent = critCount;
        badge.classList.remove('hidden');
    } else {
        badge.classList.add('hidden');
    }

    updateStatus(true, state.count, state.source);
    showSection('dashboard');
    renderDashboard();
}

/* ==================== Navigation Helpers ==================== */
function showSection(targetId) {
    document.querySelectorAll('.content-section').forEach((s) => s.classList.remove('active'));
    const section = document.getElementById(targetId);
    if (section) section.classList.add('active');

    document.querySelectorAll('.nav-item').forEach((item) => {
        item.classList.toggle('active', item.dataset.target === targetId);
    });

    const meta = PAGE_META[targetId] || PAGE_META.welcome;
    document.getElementById('page-title').textContent = meta.title;
    document.getElementById('page-subtitle').textContent = meta.subtitle;
}

function activateSection(targetId) {
    // Allow CSS layout to settle before Plotly renders/resizes
    requestAnimationFrame(() => {
        if (targetId === 'dashboard') renderDashboard();
        else if (targetId === 'abc-xyz') renderAbcXyz();
        else if (targetId === 'alerts') renderAlertsSection();
        else if (targetId === 'suppliers') renderSuppliers();
        else if (targetId === 'simulator') {
            if (!state.simInitialized) {
                state.simInitialized = true;
                runSimulation();
            } else {
                const chart = document.getElementById('sim-chart');
                if (chart && chart.data) Plotly.Plots.resize(chart);
            }
        }
    });
}

function updateStatus(connected, count = 0, source = '') {
    const pill = document.getElementById('data-status');
    const text = document.getElementById('data-status-text');
    if (!pill || !text) return;
    pill.classList.toggle('status-ready', connected);
    pill.classList.toggle('status-idle', !connected);
    if (connected) {
        const label = source === 'demo' ? 'Démo' : source;
        text.textContent = `${count} articles (${label})`;
    } else {
        text.textContent = 'Aucune donnée';
    }
}

/* ==================== Dashboard ==================== */
function renderDashboard() {
    if (!state.dashboard) return;
    const { kpis, alerts, chart_data } = state.dashboard;

    document.getElementById('kpi-service').textContent = `${(kpis.taux_service_global * 100).toFixed(1)}%`;
    document.getElementById('kpi-value').textContent = formatCurrency(kpis.valeur_stock_total);
    document.getElementById('kpi-holding-hint').textContent = `Coût possession : ${formatCurrency(kpis.cout_total_immobilise)}`;
    document.getElementById('kpi-alerts').textContent = kpis.nb_alertes?.CRITIQUE ?? 0;
    document.getElementById('kpi-ruptures').textContent = kpis.articles_en_rupture ?? 0;
    document.getElementById('kpi-rotation').textContent = `${Number(kpis.taux_rotation_moyen || 0).toFixed(1)}×`;
    document.getElementById('kpi-coverage').textContent = `${Number(kpis.couverture_moyenne_jours || 0).toFixed(0)} j`;

    renderStockChart(chart_data);
    renderAbcDonut(kpis.valeur_par_segment || {});
    renderStatusChart(kpis.nb_alertes || {});

    const tbody = document.querySelector('#alerts-table tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (!alerts || alerts.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Aucune alerte active — tous vos stocks sont sains.</td></tr>';
        return;
    }

    alerts.slice(0, 10).forEach((alert) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><span class="badge ${getBadgeClass(alert.niveau)}">${escapeHtml(alert.niveau)}</span></td>
            <td>
                <span class="cell-primary">${escapeHtml(alert.article_nom)}</span>
                <span class="cell-sub">${escapeHtml(alert.article_id)} • ${escapeHtml(alert.fournisseur_nom || '')}</span>
            </td>
            <td class="num">${formatNumber(alert.stock_actuel)}</td>
            <td class="num">${alert.jours_avant_rupture >= 900 ? '—' : `${Number(alert.jours_avant_rupture).toFixed(1)} j`}</td>
            <td class="num"><strong>${formatNumber(alert.qte_suggeree)}</strong></td>
            <td class="center"><button type="button" class="btn-detail">Détails <i class="fas fa-chevron-right"></i></button></td>
        `;
        tr.querySelector('.btn-detail').addEventListener('click', () => openAlertModal(alert));
        tbody.appendChild(tr);
    });
}

function renderStockChart(rawData) {
    const el = document.getElementById('stock-chart');
    if (!el || !window.Plotly) return;

    let filtered = rawData || [];
    if (state.stockFilter !== 'ALL') {
        filtered = filtered.filter((d) => d.statut_stock === state.stockFilter);
    }
    const sample = filtered.slice(0, 30);

    if (sample.length === 0) {
        Plotly.purge(el);
        el.innerHTML = '<div class="empty-state">Aucun article ne correspond à ce filtre.</div>';
        return;
    }

    el.innerHTML = '';
    const ids = sample.map((d) => d.article_id);
    const names = sample.map((d) => d.article_nom || d.article_id);

    const traces = [
        {
            x: ids,
            y: sample.map((d) => d.stock_actuel),
            text: names,
            name: 'Stock Actuel',
            type: 'bar',
            marker: {
                color: sample.map((d) => getStatusColor(d.statut_stock)),
                line: { width: 0 },
            },
            hovertemplate: '<b>%{text}</b> (%{x})<br>Stock : %{y:.0f}<extra></extra>',
        },
        {
            x: ids,
            y: sample.map((d) => d.rop),
            name: 'Point de Commande (ROP)',
            type: 'scatter',
            mode: 'lines+markers',
            line: { color: '#0284c7', width: 2.2, dash: 'dash' },
            marker: { size: 5 },
            hovertemplate: 'ROP : %{y:.1f}<extra></extra>',
        },
        {
            x: ids,
            y: sample.map((d) => d.stock_securite),
            name: 'Stock de Sécurité (SS)',
            type: 'scatter',
            mode: 'lines+markers',
            line: { color: '#dc2626', width: 2, dash: 'dot' },
            marker: { size: 4 },
            hovertemplate: 'SS : %{y:.1f}<extra></extra>',
        },
    ];

    const layout = basePlotlyLayout({
        height: 390,
        margin: { t: 44, b: 78, l: 56, r: 20 },
        legend: { orientation: 'h', y: 1.13, x: 0.5, xanchor: 'center' },
        xaxis: { tickangle: -40, gridcolor: 'transparent' },
        yaxis: { title: 'Unités', gridcolor: '#e2e8f0' },
        bargap: 0.25,
    });

    Plotly.newPlot(el, traces, layout, { responsive: true, displayModeBar: false });
}

function renderAbcDonut(valeurParSegment) {
    const el = document.getElementById('abc-donut-chart');
    if (!el || !window.Plotly) return;

    const values = [valeurParSegment.A || 0, valeurParSegment.B || 0, valeurParSegment.C || 0];
    const trace = {
        labels: ['Classe A', 'Classe B', 'Classe C'],
        values,
        type: 'pie',
        hole: 0.6,
        marker: { colors: ['#0b2545', '#0284c7', '#7dd3fc'] },
        textinfo: 'label+percent',
        textposition: 'outside',
        hovertemplate: '<b>%{label}</b><br>%{value:,.0f} MAD (%{percent})<extra></extra>',
    };

    const layout = basePlotlyLayout({
        height: 310,
        margin: { t: 24, b: 24, l: 24, r: 24 },
        showlegend: false,
    });

    Plotly.newPlot(el, [trace], layout, { responsive: true, displayModeBar: false });
}

function renderStatusChart(nbAlertes) {
    const el = document.getElementById('status-bar-chart');
    if (!el || !window.Plotly) return;

    const labels = ['CRITIQUE', 'PRÉVENTIF', 'OK', 'DORMANT'];
    const values = labels.map((l) => nbAlertes[l] || 0);
    const colors = ['#dc2626', '#d97706', '#059669', '#64748b'];

    const trace = {
        x: labels,
        y: values,
        type: 'bar',
        text: values.map(String),
        textposition: 'outside',
        marker: { color: colors },
        hovertemplate: '<b>%{x}</b> : %{y} article(s)<extra></extra>',
    };

    const layout = basePlotlyLayout({
        height: 310,
        margin: { t: 30, b: 46, l: 44, r: 20 },
        yaxis: { gridcolor: '#e2e8f0', title: 'Articles' },
        xaxis: { gridcolor: 'transparent' },
    });

    Plotly.newPlot(el, [trace], layout, { responsive: true, displayModeBar: false });
}

/* ==================== ABC-XYZ ==================== */
function renderAbcXyz() {
    if (!state.abcXyz || !window.Plotly) return;
    const data = state.abcXyz;

    document.getElementById('abc-count-a').textContent = data.filter((d) => d.segment_abc === 'A').length;
    document.getElementById('abc-count-b').textContent = data.filter((d) => d.segment_abc === 'B').length;
    document.getElementById('abc-count-c').textContent = data.filter((d) => d.segment_abc === 'C').length;

    const abc = ['A', 'B', 'C'];
    const xyz = ['X', 'Y', 'Z'];
    const xLabels = ['X (Stable)', 'Y (Variable)', 'Z (Erratique)'];
    const yLabels = ['A (Haute)', 'B (Moyenne)', 'C (Faible)'];
    const matrix = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];

    data.forEach((d) => {
        const i = abc.indexOf(d.segment_abc);
        const j = xyz.indexOf(d.segment_xyz);
        if (i >= 0 && j >= 0) matrix[i][j]++;
    });

    const total = data.length || 1;
    const maxVal = Math.max(...matrix.flat(), 1);
    const annotations = [];

    for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
            const count = matrix[i][j];
            const pct = ((count / total) * 100).toFixed(0);
            const isDark = count / maxVal > 0.55;
            annotations.push({
                x: xLabels[j],
                y: yLabels[i],
                text: `<b>${count}</b><br><span style="font-size:11px">${pct}%</span>`,
                font: { family: 'Inter', size: 15, color: isDark ? '#ffffff' : '#0b2545' },
                showarrow: false,
            });
        }
    }

    const heatmapTrace = {
        z: matrix,
        x: xLabels,
        y: yLabels,
        type: 'heatmap',
        colorscale: [
            [0, '#f0f9ff'],
            [0.35, '#bae6fd'],
            [0.7, '#0284c7'],
            [1, '#0b2545'],
        ],
        showscale: true,
        hovertemplate: '%{y} / %{x}<br>%{z} article(s)<extra></extra>',
    };

    Plotly.newPlot('abc-xyz-heatmap', [heatmapTrace], basePlotlyLayout({
        height: 390,
        margin: { t: 24, b: 60, l: 84, r: 20 },
        xaxis: { title: 'Stabilité de la demande (XYZ)' },
        yaxis: { autorange: 'reversed', title: 'Valeur annuelle (ABC)' },
        annotations,
    }), { responsive: true, displayModeBar: false });

    const groups = {
        A: { name: 'Classe A (Haute)', color: '#dc2626', x: [], y: [], text: [], size: [] },
        B: { name: 'Classe B (Moyenne)', color: '#d97706', x: [], y: [], text: [], size: [] },
        C: { name: 'Classe C (Faible)', color: '#0284c7', x: [], y: [], text: [], size: [] },
    };

    data.forEach((d) => {
        const g = groups[d.segment_abc];
        if (!g || d.valeur_annuelle <= 0) return;
        g.x.push(d.valeur_annuelle);
        g.y.push(Math.min(d.cv, 3));
        g.text.push(`<b>${escapeHtml(d.article_nom)}</b> (${d.segment})<br>Valeur : ${formatCurrency(d.valeur_annuelle)}<br>CV : ${Number(d.cv).toFixed(2)}`);
        g.size.push(Math.max(8, Math.min(28, Math.log10((d.stock_actuel || 0) + 1) * 9 + 6)));
    });

    const scatterTraces = Object.values(groups).map((g) => ({
        x: g.x,
        y: g.y,
        name: g.name,
        mode: 'markers',
        text: g.text,
        hovertemplate: '%{text}<extra></extra>',
        marker: {
            size: g.size,
            color: g.color,
            opacity: 0.78,
            line: { color: '#ffffff', width: 1.5 },
        },
    }));

    Plotly.newPlot('abc-xyz-scatter', scatterTraces, basePlotlyLayout({
        height: 390,
        margin: { t: 36, b: 64, l: 58, r: 20 },
        xaxis: { title: 'Valeur Annuelle (MAD, échelle log)', type: 'log', gridcolor: '#e2e8f0' },
        yaxis: { title: 'Coeff. de Variation (CV)', gridcolor: '#e2e8f0' },
        legend: { orientation: 'h', y: 1.12, x: 0.5, xanchor: 'center' },
    }), { responsive: true, displayModeBar: false });

    renderAbcDetailTable();
}

function renderAbcDetailTable() {
    const tbody = document.querySelector('#abc-detail-table tbody');
    if (!tbody) return;

    let rows = state.abcXyz || [];
    if (state.abcFilter !== 'ALL') rows = rows.filter((d) => d.segment_abc === state.abcFilter);
    if (state.abcSearch) {
        rows = rows.filter((d) =>
            (d.article_nom || '').toLowerCase().includes(state.abcSearch) ||
            (d.article_id || '').toLowerCase().includes(state.abcSearch) ||
            (d.segment || '').toLowerCase().includes(state.abcSearch)
        );
    }

    tbody.innerHTML = '';
    if (rows.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Aucun article trouvé.</td></tr>';
        return;
    }

    rows.forEach((d) => {
        const segClass = d.segment_abc === 'A' ? 'badge-red' : d.segment_abc === 'B' ? 'badge-orange' : 'badge-blue';
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><code>${escapeHtml(d.article_id)}</code></td>
            <td><span class="cell-primary">${escapeHtml(d.article_nom)}</span></td>
            <td class="center"><span class="badge ${segClass}">${escapeHtml(d.segment)}</span></td>
            <td class="num">${formatCurrency(d.valeur_annuelle)}</td>
            <td class="num">${d.cv >= 900 ? '—' : Number(d.cv).toFixed(2)}</td>
            <td class="num">${formatNumber(d.stock_actuel)}</td>
            <td class="center"><span class="badge ${getBadgeClass(d.statut_stock)}">${escapeHtml(d.statut_stock)}</span></td>
        `;
        tbody.appendChild(tr);
    });
}

/* ==================== Alerts ==================== */
function renderAlertsSection() {
    const alerts = state.alerts || [];
    const countBy = (lvl) => alerts.filter((a) => a.niveau === lvl).length;

    document.getElementById('alert-cnt-all').textContent = alerts.length;
    document.getElementById('alert-cnt-crit').textContent = countBy('CRITIQUE');
    document.getElementById('alert-cnt-prev').textContent = countBy('PRÉVENTIF');
    document.getElementById('alert-cnt-surv').textContent = countBy('SURVEILLANCE');
    document.getElementById('alert-cnt-dorm').textContent = countBy('DORMANT');

    renderFullAlertsTable();
}

function getFilteredAlerts() {
    let list = state.alerts || [];
    if (state.alertLevel !== 'ALL') list = list.filter((a) => a.niveau === state.alertLevel);
    if (state.alertSearch) {
        list = list.filter((a) =>
            (a.article_nom || '').toLowerCase().includes(state.alertSearch) ||
            (a.article_id || '').toLowerCase().includes(state.alertSearch) ||
            (a.fournisseur_nom || '').toLowerCase().includes(state.alertSearch)
        );
    }
    return list;
}

function renderFullAlertsTable() {
    const tbody = document.querySelector('#full-alerts-table tbody');
    if (!tbody) return;

    const list = getFilteredAlerts();
    document.getElementById('alerts-count-label').textContent = `${list.length} alerte(s) affichée(s) sur ${state.alerts.length}`;

    tbody.innerHTML = '';
    if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Aucune alerte correspondant aux critères.</td></tr>';
        return;
    }

    list.forEach((alert) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><span class="badge ${getBadgeClass(alert.niveau)}">${escapeHtml(alert.niveau)}</span></td>
            <td>
                <span class="cell-primary">${escapeHtml(alert.article_nom)}</span>
                <span class="cell-sub">${escapeHtml(alert.article_id)}</span>
            </td>
            <td class="num">${formatNumber(alert.stock_actuel)}</td>
            <td class="num">${alert.jours_avant_rupture >= 900 ? '—' : `${Number(alert.jours_avant_rupture).toFixed(1)} j`}</td>
            <td>${escapeHtml(alert.fournisseur_nom || '—')}</td>
            <td class="num"><strong>${formatNumber(alert.qte_suggeree)}</strong></td>
            <td>${escapeHtml(alert.date_limite || '—')}</td>
            <td class="center"><button type="button" class="btn-detail">Détails</button></td>
        `;
        tr.querySelector('.btn-detail').addEventListener('click', () => openAlertModal(alert));
        tbody.appendChild(tr);
    });
}

function exportAlertsCsv() {
    const list = getFilteredAlerts();
    if (list.length === 0) {
        showToast('Aucune alerte à exporter.', 'info');
        return;
    }
    const headers = ['niveau', 'article_id', 'article_nom', 'stock_actuel', 'jours_avant_rupture', 'fournisseur_nom', 'qte_suggeree', 'date_limite', 'message'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = '\ufeff' + [headers.join(';'), ...list.map((a) => headers.map((h) => esc(a[h])).join(';'))].join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `abdelog_alertes_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`${list.length} alerte(s) exportée(s) en CSV.`, 'success');
}

/* ==================== Suppliers ==================== */
function renderSuppliers() {
    const suppliers = state.suppliers || [];
    if (suppliers.length === 0) return;

    const avg = (fn) => suppliers.reduce((acc, s) => acc + fn(s), 0) / suppliers.length;
    document.getElementById('sup-count').textContent = suppliers.length;
    document.getElementById('sup-avg-score').textContent = `${avg((s) => s.score_fiabilite).toFixed(1)}%`;
    document.getElementById('sup-avg-lead').textContent = `${avg((s) => s.delai_moyen_reel).toFixed(1)} j`;
    document.getElementById('sup-avg-conf').textContent = `${(avg((s) => s.taux_conformite) * 100).toFixed(0)}%`;

    const tbody = document.querySelector('#suppliers-table tbody');
    if (tbody) {
        tbody.innerHTML = '';
        suppliers.forEach((s) => {
            const tier = s.score_fiabilite >= 80 ? 'high' : s.score_fiabilite >= 60 ? 'mid' : 'low';
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>
                    <span class="cell-primary">${escapeHtml(s.fournisseur_nom)}</span>
                    <span class="cell-sub">${escapeHtml(s.fournisseur_id)}</span>
                </td>
                <td>
                    <div class="score-cell">
                        <div class="score-bar"><div class="score-bar-fill ${tier}" style="width:${Math.min(100, Math.max(0, s.score_fiabilite))}%"></div></div>
                        <span class="score-num">${s.score_fiabilite}%</span>
                    </div>
                </td>
                <td class="num">${s.delai_moyen_reel} j</td>
                <td class="num">${(s.taux_conformite * 100).toFixed(0)}%</td>
                <td class="num">${s.nb_articles ?? '—'}</td>
            `;
            tbody.appendChild(tr);
        });
    }

    // Radar Chart for Top 5 suppliers
    const el = document.getElementById('supplier-radar');
    if (!el || !window.Plotly) return;

    const palette = ['#0284c7', '#0b2545', '#0d9488', '#d97706', '#dc2626'];
    const theta = ['Délai (40%)', 'Conformité (30%)', 'Régularité (30%)', 'Délai (40%)'];

    const traces = suppliers.slice(0, 5).map((s, idx) => ({
        type: 'scatterpolar',
        r: [s.score_delai, s.score_quantite, s.score_regularite, s.score_delai],
        theta,
        fill: 'toself',
        opacity: 0.65,
        name: s.fournisseur_nom,
        line: { color: palette[idx % palette.length], width: 2 },
        hovertemplate: `<b>${escapeHtml(s.fournisseur_nom)}</b><br>%{theta} : %{r:.1f}/100<extra></extra>`,
    }));

    Plotly.newPlot(el, traces, basePlotlyLayout({
        height: 380,
        margin: { t: 40, b: 48, l: 48, r: 48 },
        polar: {
            radialaxis: { visible: true, range: [0, 100], gridcolor: '#e2e8f0' },
            angularaxis: { gridcolor: '#e2e8f0' },
        },
        legend: { orientation: 'h', y: -0.15, x: 0.5, xanchor: 'center' },
    }), { responsive: true, displayModeBar: false });
}

/* ==================== Simulator ==================== */
async function runSimulation() {
    if (!state.loaded) return;

    const serviceVal = parseFloat(document.getElementById('sim-service').value);
    const leadVal = parseFloat(document.getElementById('sim-lead').value);
    const demandVal = parseFloat(document.getElementById('sim-demand').value);
    const shortageVal = parseFloat(document.getElementById('sim-shortage').value);

    const payload = {
        delta_service: serviceVal / 100 - 0.95,
        delta_delai: leadVal,
        delta_demande: demandVal / 100,
        cout_rupture_facteur: shortageVal,
        source: state.source,
    };
    if (state.rawRows) payload.rows = state.rawRows;

    showLoader(true, 'Simulation en cours...');
    try {
        const res = await fetch('/api/simulate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || data.error) {
            showToast(data.error || 'Erreur lors de la simulation.', 'error');
            return;
        }

        const s = data.summary;
        document.getElementById('sim-kpi-cost').textContent = formatCurrency(s.total_cout_simule);
        updateDelta('sim-kpi-cost-delta', `${s.delta_cout_pct >= 0 ? '+' : ''}${s.delta_cout_pct.toFixed(1)}% vs actuel`, s.delta_cout_pct);

        document.getElementById('sim-kpi-cap').textContent = formatCurrency(s.total_capital_simule);
        updateDelta('sim-kpi-cap-delta', `${s.delta_capital >= 0 ? '+' : ''}${formatCurrency(s.delta_capital)}`, s.delta_capital);

        document.getElementById('sim-kpi-rupt').textContent = formatCurrency(s.total_rupture_simule);
        const ruptDiff = s.total_rupture_simule - s.total_rupture_actuel;
        const ruptPct = s.total_cout_actuel > 0 ? (ruptDiff / s.total_cout_actuel) * 100 : 0;
        updateDelta('sim-kpi-rupt-delta', `${ruptPct >= 0 ? '+' : ''}${ruptPct.toFixed(1)}% impact TCO`, ruptPct);

        renderSimChart(data.details);

        const tbody = document.querySelector('#sim-table tbody');
        if (tbody) {
            tbody.innerHTML = '';
            const sorted = [...data.details].sort(
                (a, b) => Math.abs(b.cout_total_simule - b.cout_total_actuel) - Math.abs(a.cout_total_simule - a.cout_total_actuel)
            );
            sorted.slice(0, 15).forEach((d) => {
                const delta = d.cout_total_simule - d.cout_total_actuel;
                const cls = Math.abs(delta) < 1 ? 'delta-neutral' : delta > 0 ? 'delta-positive' : 'delta-negative';
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td>
                        <span class="cell-primary">${escapeHtml(d.article_nom)}</span>
                        <span class="cell-sub">${escapeHtml(d.article_id)} • Classe ${escapeHtml(d.segment_abc || '')}</span>
                    </td>
                    <td class="num">${Number(d.ss_simule).toFixed(1)}</td>
                    <td class="num">${formatCurrency(d.cout_poss_simule)}</td>
                    <td class="num">${formatCurrency(d.cout_rupt_simule)}</td>
                    <td class="num"><span class="kpi-delta ${cls}">${delta >= 0 ? '+' : ''}${formatCurrency(delta)}</span></td>
                `;
                tbody.appendChild(tr);
            });
        }
    } catch (err) {
        console.error(err);
        showToast('Erreur réseau lors de la simulation.', 'error');
    } finally {
        showLoader(false);
    }
}

function updateDelta(id, text, rawDelta) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    if (Math.abs(rawDelta) < 0.05) el.className = 'kpi-delta delta-neutral';
    else el.className = `kpi-delta ${rawDelta > 0 ? 'delta-positive' : 'delta-negative'}`;
}

function renderSimChart(details) {
    const el = document.getElementById('sim-chart');
    if (!el || !window.Plotly) return;

    const sample = [...details]
        .sort((a, b) => Math.abs(b.cout_total_simule - b.cout_total_actuel) - Math.abs(a.cout_total_simule - a.cout_total_actuel))
        .slice(0, 10);

    const ids = sample.map((d) => d.article_id);

    const traces = [
        { x: ids, y: sample.map((d) => d.cout_cmd_actuel), name: 'Commande (Act)', type: 'bar', offsetgroup: 'act', marker: { color: '#0b2545' } },
        { x: ids, y: sample.map((d) => d.cout_poss_actuel), name: 'Possession (Act)', type: 'bar', offsetgroup: 'act', base: sample.map((d) => d.cout_cmd_actuel), marker: { color: '#334155' } },
        { x: ids, y: sample.map((d) => d.cout_rupt_actuel), name: 'Rupture (Act)', type: 'bar', offsetgroup: 'act', base: sample.map((d) => d.cout_cmd_actuel + d.cout_poss_actuel), marker: { color: '#64748b' } },

        { x: ids, y: sample.map((d) => d.cout_cmd_simule), name: 'Commande (Sim)', type: 'bar', offsetgroup: 'sim', marker: { color: '#0369a1' } },
        { x: ids, y: sample.map((d) => d.cout_poss_simule), name: 'Possession (Sim)', type: 'bar', offsetgroup: 'sim', base: sample.map((d) => d.cout_cmd_simule), marker: { color: '#0ea5e9' } },
        { x: ids, y: sample.map((d) => d.cout_rupt_simule), name: 'Rupture (Sim)', type: 'bar', offsetgroup: 'sim', base: sample.map((d) => d.cout_cmd_simule + d.cout_poss_simule), marker: { color: '#b91c1c' } },
    ];

    Plotly.newPlot(el, traces, basePlotlyLayout({
        barmode: 'group',
        height: 390,
        margin: { t: 48, b: 70, l: 64, r: 20 },
        legend: { orientation: 'h', y: 1.16, x: 0.5, xanchor: 'center', font: { size: 11 } },
        xaxis: { title: 'Articles (Top 10 impact)', tickangle: -35, gridcolor: 'transparent' },
        yaxis: { title: 'Coût Annuel (MAD)', gridcolor: '#e2e8f0' },
    }), { responsive: true, displayModeBar: false });
}

/* ==================== Modal, Toast, Loader & Utils ==================== */
function openAlertModal(alert) {
    const modal = document.getElementById('alert-modal');
    const badge = document.getElementById('modal-badge');
    badge.className = `badge ${getBadgeClass(alert.niveau)}`;
    badge.textContent = alert.niveau;

    document.getElementById('modal-title').textContent = `${alert.article_nom} (${alert.article_id})`;
    document.getElementById('modal-body').innerHTML = `
        <div class="modal-message">${escapeHtml(alert.message || 'Aucune recommandation supplémentaire.')}</div>
        <div class="modal-metrics">
            <div class="metric-box"><span>Stock Actuel</span><strong>${formatNumber(alert.stock_actuel)} u</strong></div>
            <div class="metric-box"><span>Point de Commande (ROP)</span><strong>${alert.rop != null ? formatNumber(alert.rop, 1) : '—'} u</strong></div>
            <div class="metric-box"><span>Stock de Sécurité (SS)</span><strong>${alert.stock_securite != null ? formatNumber(alert.stock_securite, 1) : '—'} u</strong></div>
            <div class="metric-box"><span>Quantité Suggérée (EOQ)</span><strong>${formatNumber(alert.qte_suggeree)} u</strong></div>
            <div class="metric-box"><span>Fournisseur</span><strong>${escapeHtml(alert.fournisseur_nom || '—')}</strong></div>
            <div class="metric-box"><span>Date Limite Estimée</span><strong>${escapeHtml(alert.date_limite || '—')}</strong></div>
        </div>
    `;
    modal.classList.remove('hidden');
}

function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const icon = type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-exclamation-circle' : 'fa-info-circle';
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<i class="fas ${icon}"></i><span>${escapeHtml(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(20px)';
        toast.style.transition = 'all 0.25s ease';
        setTimeout(() => toast.remove(), 260);
    }, 3800);
}

function showLoader(show, text = 'Analyse en cours...') {
    const loader = document.getElementById('loader');
    const loaderText = document.getElementById('loader-text');
    if (loaderText) loaderText.textContent = text;
    if (loader) loader.classList.toggle('hidden', !show);
}

function basePlotlyLayout(overrides) {
    return Object.assign(
        {
            font: { family: 'Inter, sans-serif', color: '#0f172a', size: 12 },
            paper_bgcolor: 'rgba(0,0,0,0)',
            plot_bgcolor: 'rgba(0,0,0,0)',
            hovermode: 'closest',
            hoverlabel: { bgcolor: '#0b2545', font: { color: '#ffffff', family: 'Inter' } },
        },
        overrides
    );
}

function formatCurrency(val) {
    if (val === undefined || val === null || Number.isNaN(Number(val))) return '--';
    const n = Number(val);
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M MAD`;
    if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}K MAD`;
    return `${sign}${abs.toFixed(0)} MAD`;
}

function formatNumber(val, decimals = 0) {
    if (val === undefined || val === null || Number.isNaN(Number(val))) return '—';
    return Number(val).toLocaleString('fr-FR', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });
}

function getBadgeClass(niveau) {
    if (niveau === 'CRITIQUE') return 'badge-red';
    if (niveau === 'PRÉVENTIF') return 'badge-orange';
    if (niveau === 'SURVEILLANCE') return 'badge-yellow';
    if (niveau === 'OK') return 'badge-green';
    return 'badge-slate';
}

function getStatusColor(statut) {
    if (statut === 'CRITIQUE') return '#b91c1c';
    if (statut === 'PRÉVENTIF') return '#b45309';
    if (statut === 'OK') return '#047857';
    return '#475569';
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
