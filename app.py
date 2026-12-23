"""Launch ChargeWise with streamlit run app.py."""

import base64
import logging
import os
import shutil
from tempfile import NamedTemporaryFile
from threading import Lock

# Keep native numerical libraries within a small shared CPU budget.
for variable in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(variable, "2")
import streamlit as st
import streamlit.components.v1 as components
from chargewise.common import ROOT, PROCESSED, REPORTS
from chargewise.results import scenario, study, analytical

ASSETS = ROOT / "ui/assets"
st.set_page_config(
    page_title="ChargeWise · EV charging demand forecasting",
    page_icon=str(ASSETS / "favicon.png"),
    layout="wide",
    initial_sidebar_state="collapsed",
)
# The interface is one component that fills the window. Streamlit turns off scrolling on component
# frames, so the page inside the frame owns its scroll area and this host page must not scroll or
# clip it. The splash sits behind the frame and shows until the first results are drawn over it.
LOCKUP = base64.b64encode((ASSETS / "logo-lockup.svg").read_bytes()).decode()
st.markdown(
    """<style>
header, footer, [data-testid="stToolbar"], [data-testid="stDecoration"],
[data-testid="stStatusWidget"], [data-testid="stSidebar"] { display: none !important; }
html, body, .stApp { background: #f3f7f6; }
.stMain { overflow: hidden; }
.block-container { padding: 0 !important; max-width: none !important; }
[data-stale="true"] { opacity: 1 !important; }
iframe[title*="chargewise"] {
  position: fixed; inset: 0; z-index: 2; display: block; width: 100vw !important;
  height: 100dvh !important; border: 0;
}
.cw-splash {
  position: fixed; inset: 0; z-index: 0; display: grid; place-content: center; justify-items: center;
  gap: 18px; background: radial-gradient(60% 60% at 50% 40%, #fff, #e9f7f2); color: #52676b;
  font: 500 15px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
}
.cw-splash img { width: min(320px, 70vw); }
.cw-splash span { width: 190px; height: 3px; border-radius: 3px; background:
  linear-gradient(90deg, #d5ebe5 35%, #007e75 50%, #d5ebe5 65%) 0 0 / 300% 100%; animation: cw-load 1.3s linear infinite; }
@keyframes cw-load { from { background-position: 100% 0; } to { background-position: 0 0; } }
@media (prefers-reduced-motion: reduce) { .cw-splash span { animation: none; } }
.st-key-problem {
  position: fixed; z-index: 5; top: 50%; left: 50%; width: min(520px, calc(100vw - 32px)); padding: 26px 28px;
  transform: translate(-50%, -50%); border: 1px solid #cddad7; border-radius: 18px; background: #fff;
  box-shadow: 0 24px 60px -18px rgb(16 37 43 / .35);
}
</style><div class="cw-splash" role="status"><img alt="ChargeWise" src="data:image/svg+xml;base64,"""
    + LOCKUP
    + """"><div>Loading the saved study</div><span></span></div>""",
    unsafe_allow_html=True,
)
component = components.declare_component("chargewise_console", path=str(ROOT / "ui"))
EXPORTS = [
    PROCESSED / "hourly.csv",
    PROCESSED / "predictions_energy.csv",
    PROCESSED / "predictions_arrivals.csv",
    REPORTS / "metrics_arrivals.csv",
    REPORTS / "metrics_energy.csv",
    REPORTS / "replay_metrics.csv",
    REPORTS / "data_quality.md",
]


@st.cache_data(show_spinner=False)
def research(version):
    public = ROOT / "static"
    public.mkdir(exist_ok=True)
    for source in EXPORTS:
        target = public / source.name
        if target.exists() and target.stat().st_mtime_ns == source.stat().st_mtime_ns:
            continue
        with NamedTemporaryFile(dir=public, delete=False) as temporary:
            name = temporary.name
        try:
            shutil.copy2(source, name)
            os.replace(name, target)
        finally:
            if os.path.exists(name):
                os.unlink(name)
    return study()


@st.cache_data(show_spinner=False)
def analysis(version):
    return analytical()


@st.cache_data(show_spinner=False, max_entries=24)
def day(settings, version):
    with scenario_lock():
        return scenario(**settings)


@st.cache_resource
def scenario_lock():
    return Lock()


settings = st.session_state.setdefault(
    "settings",
    dict(
        date="2019-11-20",
        capacity=60,
        flat=False,
        factor=1.0,
        arrival_model="XGBoost direct",
    ),
)
try:
    inputs = [
        *PROCESSED.glob("*.parquet"),
        *EXPORTS,
        REPORTS / "experiment.json",
        REPORTS / "data_quality.json",
        ROOT / "config.json",
        ROOT / "chargewise/simulate.py",
        ROOT / "chargewise/results.py",
        ROOT / "chargewise/periods.py",
        ROOT / "chargewise/forecast.py",
    ]
    version = tuple((p.name, p.stat().st_mtime_ns) for p in inputs)
    study_data = research(version)
    request = component(
        study=study_data,
        day=day(settings, version),
        analysis=analysis(version),
        key="console",
        default=None,
    )
    if request and request != settings:
        if (
            request["date"] not in study_data["dates"]
            or request["arrival_model"] not in study_data["arrivalModels"]
            or not 20 <= request["capacity"] <= 140
            or not 0.5 <= request["factor"] <= 1.5
        ):
            raise ValueError("Scenario outside supported settings")
        st.session_state.settings = request
        st.rerun()
except Exception as exc:
    logging.getLogger("chargewise").exception("The study could not be shown")
    with st.container(key="problem"):
        st.markdown("#### The saved study could not be opened")
        st.write(f"Reason: {exc}")
        st.caption(
            "The interface needs the saved results in data/processed and reports. "
            "The terminal that runs the app shows the full error."
        )
        if st.button("Restore default scenario", type="primary"):
            st.session_state.pop("settings", None)
            st.rerun()
