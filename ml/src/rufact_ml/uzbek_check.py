"""The Uzbek wording check the model server runs: named signs, plus the draft style model when one
is configured. It only warns. It never says a text is true."""

from pathlib import Path

import joblib
import sklearn
from sklearn.pipeline import Pipeline

from rufact_ml.uzbek_script import prepare
from rufact_ml.uzbek_signs import Check, check


def load_style_model(path: str | None) -> Pipeline | None:
    """The model is optional. Name only a file you built: loading a joblib file runs its code."""
    if not path:
        return None
    artifact = joblib.load(Path(path))
    if not isinstance(artifact, dict) or artifact.get("language") != "uz":
        raise ValueError(f"{Path(path).name} is not an Uzbek style model.")
    if artifact.get("sklearn_version") != sklearn.__version__:
        raise ValueError(f"{Path(path).name} was built with another scikit-learn; train it again.")
    return artifact["base_model"]


def check_wording(text: str, model: Pipeline | None = None) -> Check:
    score = 0.0 if model is None else float(model.predict_proba([prepare(text)])[0, 1])
    return check(text, score)
