import math
import os
import pandas as pd
import numpy as np
from io import StringIO
from flask import Flask, request, jsonify, send_from_directory, Response
from werkzeug.utils import secure_filename

# Import core logic
from core.data_loader import load_file, save_to_sqlite, load_from_sqlite
from core.inventory_engine import compute_all
from core.alert_engine import generate_alerts
from core.kpi_calculator import compute_kpis
from core.simulator import simulate, get_simulation_summary
from core.supplier_scorer import score_suppliers, get_supplier_details

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
IS_VERCEL = bool(os.environ.get('VERCEL'))

if IS_VERCEL:
    UPLOAD_FOLDER = '/tmp/uploads'
    DB_PATH = '/tmp/stocks.db'
else:
    UPLOAD_FOLDER = os.path.join(BASE_DIR, 'uploads')
    DB_PATH = os.path.join(BASE_DIR, 'data', 'stocks.db')

SAMPLE_PATH = os.path.join(BASE_DIR, 'sample_data.xlsx')

app = Flask(__name__, static_folder=os.path.join(BASE_DIR, 'static'))
app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER
app.config['MAX_CONTENT_LENGTH'] = 10 * 1024 * 1024  # 10 MB max

try:
    os.makedirs(UPLOAD_FOLDER, exist_ok=True)
except OSError:
    pass

# In-memory cache (warm containers / local runs)
current_df = None
current_source = None  # 'demo' or filename


def _sanitize_value(val):
    """Convert numpy/pandas values and NaN/Inf to clean JSON-safe primitives."""
    if val is None:
        return None
    if isinstance(val, dict):
        return {k: _sanitize_value(v) for k, v in val.items()}
    if isinstance(val, (list, tuple)):
        return [_sanitize_value(v) for v in val]
    if isinstance(val, (np.integer,)):
        return int(val)
    if isinstance(val, (np.floating, float)):
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return 0.0
        return f
    if isinstance(val, (np.bool_,)):
        return bool(val)
    if isinstance(val, pd.Timestamp):
        if pd.isna(val):
            return None
        return val.strftime('%Y-%m-%d')
    try:
        if pd.isna(val):
            return None
    except (TypeError, ValueError):
        pass
    return val


def _process_raw_df(df_raw: pd.DataFrame) -> pd.DataFrame:
    df_enriched = compute_all(df_raw)
    df_enriched = score_suppliers(df_enriched)
    return df_enriched


def _persist_df(df: pd.DataFrame) -> None:
    try:
        save_to_sqlite(df, db_path=DB_PATH)
    except Exception:
        # Read-only or ephemeral filesystem — keep working in memory
        pass


def _get_current_df():
    global current_df
    if current_df is not None:
        return current_df
    loaded = load_from_sqlite(db_path=DB_PATH)
    if loaded is not None:
        current_df = loaded
    return current_df


def _build_alerts_list(df: pd.DataFrame) -> list:
    df_alerts = generate_alerts(df)
    if df_alerts.empty:
        return []
    # Enrich alerts with ROP and SS for detailed modal views
    meta = df[['article_id', 'rop', 'stock_securite', 'prix_unitaire', 'segment']].drop_duplicates('article_id')
    df_alerts = df_alerts.merge(meta, on='article_id', how='left')
    return _sanitize_value(df_alerts.to_dict(orient='records'))


def _build_full_bundle(df: pd.DataFrame, source_label: str = '') -> dict:
    kpis = _sanitize_value(compute_kpis(df))
    alerts = _build_alerts_list(df)

    chart_cols = ['article_id', 'article_nom', 'stock_actuel', 'rop', 'stock_securite', 'statut_stock', 'segment_abc']
    chart_data = _sanitize_value(df[chart_cols].to_dict(orient='records'))

    abc_cols = [
        'article_id', 'article_nom', 'segment_abc', 'segment_xyz',
        'segment', 'valeur_annuelle', 'cv', 'stock_actuel', 'statut_stock', 'prix_unitaire'
    ]
    abc_xyz = _sanitize_value(df[abc_cols].to_dict(orient='records'))

    suppliers = _sanitize_value(get_supplier_details(df).to_dict(orient='records'))

    # Serializable compact raw rows so serverless simulation works even on cold containers
    raw_cols = [
        'article_id', 'article_nom', 'stock_actuel', 'consommation_moyenne_jour',
        'ecart_type_consommation', 'delai_fournisseur_jours', 'delai_ecart_type',
        'prix_unitaire', 'cout_commande', 'taux_possession',
        'fournisseur_id', 'fournisseur_nom', 'derniere_livraison_date',
        'quantite_commandee_en_cours'
    ]
    df_raw_export = df[[c for c in raw_cols if c in df.columns]].copy()
    if 'derniere_livraison_date' in df_raw_export.columns:
        df_raw_export['derniere_livraison_date'] = pd.to_datetime(
            df_raw_export['derniere_livraison_date'], errors='coerce'
        ).dt.strftime('%Y-%m-%d')
    raw_rows = _sanitize_value(df_raw_export.to_dict(orient='records')) if len(df_raw_export) <= 500 else None

    return {
        'source': source_label,
        'count': int(len(df)),
        'dashboard': {
            'kpis': kpis,
            'alerts': alerts[:10],
            'chart_data': chart_data,
        },
        'alerts': alerts,
        'abc_xyz': abc_xyz,
        'suppliers': suppliers,
        'raw_rows': raw_rows,
    }


@app.route('/')
def index():
    return send_from_directory(app.static_folder, 'index.html')


@app.route('/static/<path:path>')
def serve_static(path):
    return send_from_directory(app.static_folder, path)


@app.route('/logo.png')
def serve_logo():
    return send_from_directory(BASE_DIR, 'logo.png')


@app.route('/favicon.png')
def serve_favicon_png():
    return send_from_directory(app.static_folder, 'favicon.png')


@app.route('/favicon.ico')
def serve_favicon_ico():
    return send_from_directory(app.static_folder, 'favicon.ico')


@app.route('/api/health', methods=['GET'])
def health():
    return jsonify({
        'status': 'ok',
        'runtime': 'vercel' if IS_VERCEL else 'local',
        'has_data': _get_current_df() is not None,
    })


@app.route('/api/upload', methods=['POST'])
def upload_file():
    global current_df, current_source
    if 'file' not in request.files:
        return jsonify({'error': 'Aucun fichier reçu.'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'Aucun fichier sélectionné.'}), 400

    filename = secure_filename(file.filename)
    if not filename.lower().endswith(('.xlsx', '.xls', '.csv')):
        return jsonify({'error': 'Format non supporté. Utilisez un fichier .xlsx, .xls ou .csv.'}), 400

    os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
    file.save(filepath)

    try:
        df_raw, rapport = load_file(filepath)
        df_enriched = _process_raw_df(df_raw)
        current_df = df_enriched
        current_source = filename
        _persist_df(df_enriched)

        bundle = _build_full_bundle(df_enriched, source_label=filename)
        bundle['message'] = 'Fichier importé avec succès'
        bundle['rapport'] = _sanitize_value(rapport)
        return jsonify(bundle)
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    except Exception as e:
        return jsonify({'error': f'Erreur lors du traitement : {str(e)}'}), 500
    finally:
        try:
            if os.path.exists(filepath):
                os.remove(filepath)
        except OSError:
            pass


@app.route('/api/load_demo', methods=['POST'])
def load_demo():
    global current_df, current_source
    if not os.path.exists(SAMPLE_PATH):
        return jsonify({'error': 'Fichier de démonstration introuvable.'}), 404
    try:
        df_raw, rapport = load_file(SAMPLE_PATH)
        df_enriched = _process_raw_df(df_raw)
        current_df = df_enriched
        current_source = 'demo'
        _persist_df(df_enriched)

        bundle = _build_full_bundle(df_enriched, source_label='demo')
        bundle['message'] = 'Données de démonstration chargées'
        bundle['rapport'] = _sanitize_value(rapport)
        return jsonify(bundle)
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/dashboard', methods=['GET'])
def get_dashboard():
    df = _get_current_df()
    if df is None:
        return jsonify({'error': 'Aucune donnée chargée'}), 404

    kpis = _sanitize_value(compute_kpis(df))
    alerts = _build_alerts_list(df)
    chart_cols = ['article_id', 'article_nom', 'stock_actuel', 'rop', 'stock_securite', 'statut_stock', 'segment_abc']
    chart_data = _sanitize_value(df[chart_cols].to_dict(orient='records'))

    return jsonify({
        'kpis': kpis,
        'alerts': alerts[:10],
        'chart_data': chart_data,
    })


@app.route('/api/alerts', methods=['GET'])
def get_alerts():
    df = _get_current_df()
    if df is None:
        return jsonify({'error': 'Aucune donnée chargée'}), 404
    return jsonify(_build_alerts_list(df))


@app.route('/api/export_alerts', methods=['GET'])
def export_alerts():
    df = _get_current_df()
    if df is None:
        return jsonify({'error': 'Aucune donnée chargée'}), 404
    df_alerts = generate_alerts(df)
    buf = StringIO()
    df_alerts.to_csv(buf, index=False, sep=';')
    csv_bytes = ('\ufeff' + buf.getvalue()).encode('utf-8')
    return Response(
        csv_bytes,
        mimetype='text/csv; charset=utf-8',
        headers={'Content-Disposition': 'attachment; filename=alertes_reapprovisionnement.csv'},
    )


@app.route('/api/reset', methods=['POST'])
def reset_data():
    global current_df, current_source
    current_df = None
    current_source = None
    try:
        if os.path.exists(DB_PATH):
            os.remove(DB_PATH)
    except OSError:
        pass
    return jsonify({'message': 'Données réinitialisées'})


@app.route('/api/abc_xyz', methods=['GET'])
def get_abc_xyz():
    df = _get_current_df()
    if df is None:
        return jsonify({'error': 'Aucune donnée chargée'}), 404

    cols = [
        'article_id', 'article_nom', 'segment_abc', 'segment_xyz',
        'segment', 'valeur_annuelle', 'cv', 'stock_actuel', 'statut_stock', 'prix_unitaire'
    ]
    return jsonify(_sanitize_value(df[cols].to_dict(orient='records')))


@app.route('/api/suppliers', methods=['GET'])
def get_suppliers():
    df = _get_current_df()
    if df is None:
        return jsonify({'error': 'Aucune donnée chargée'}), 404

    suppliers = get_supplier_details(df).to_dict(orient='records')
    return jsonify(_sanitize_value(suppliers))


@app.route('/api/simulate', methods=['POST'])
def run_simulation():
    global current_df
    params = request.get_json(silent=True) or {}

    df = _get_current_df()
    # Serverless fallback: rebuild DataFrame from source/rows if container was cold-started
    if df is None:
        if params.get('source') == 'demo' and os.path.exists(SAMPLE_PATH):
            df_raw, _ = load_file(SAMPLE_PATH)
            df = _process_raw_df(df_raw)
            current_df = df
        elif isinstance(params.get('rows'), list) and len(params['rows']) > 0:
            df_raw = pd.DataFrame(params['rows'])
            df_raw['derniere_livraison_date'] = pd.to_datetime(
                df_raw.get('derniere_livraison_date'), errors='coerce'
            )
            df = _process_raw_df(df_raw)
            current_df = df

    if df is None:
        return jsonify({'error': 'Aucune donnée chargée'}), 404

    delta_delai = float(params.get('delta_delai', 0))
    delta_service = float(params.get('delta_service', 0))
    delta_demande = float(params.get('delta_demande', 0))
    cout_rupture_facteur = float(params.get('cout_rupture_facteur', 2.0))

    df_sim = simulate(df, delta_delai, delta_service, delta_demande, cout_rupture_facteur)
    summary = get_simulation_summary(df_sim)

    return jsonify({
        'summary': _sanitize_value(summary),
        'details': _sanitize_value(df_sim.to_dict(orient='records')),
    })


if __name__ == '__main__':
    app.run(debug=True, port=5000)
