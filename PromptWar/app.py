from flask import Flask, render_template, request, jsonify
import requests
from datetime import datetime

app = Flask(__name__)

ORS_BASE_URL = "https://api.openrouteservice.org/v2/directions/driving-car/json"


def fetch_routes(api_key, start_coords, end_coords):
    """Fetch up to 3 alternative routes from OpenRouteService."""
    headers = {
        "Authorization": api_key,
        "Content-Type": "application/json"
    }
    payload = {
        "coordinates": [start_coords, end_coords],
        "alternative_routes": {
            "target_count": 3,
            "weight_factor": 1.6,
            "share_factor": 0.6
        },
        "instructions": False
    }
    response = requests.post(ORS_BASE_URL, json=payload, headers=headers, timeout=8)
    response.raise_for_status()
    data = response.json()
    routes = data.get("routes", [])
    return routes


def get_night_factor():
    """Return night factor based on current hour."""
    hour = datetime.now().hour
    if hour >= 20 or hour < 5:
        return 0.3
    return 0.1


def calculate_risk(distance_m, duration_s):
    """Calculate composite risk score for a route."""
    night_factor = get_night_factor()

    distance_risk = 0.2 if distance_m > 5000 else 0.1

    speed = distance_m / duration_s if duration_s > 0 else 0
    traffic_proxy = 0.2 if speed > 10 else 0.1

    isolation_proxy = 0.2 if (duration_s < 600 and speed > 8) else 0.1

    risk = (0.3 * night_factor) + (0.25 * distance_risk) + (0.2 * traffic_proxy) + (0.25 * isolation_proxy)
    return round(risk, 4)


def generate_explanation(distance_m, duration_s, risk_score):
    """Generate human-readable explanation for the risk score."""
    reasons = []
    hour = datetime.now().hour

    if hour >= 20 or hour < 5:
        reasons.append("Increased risk due to nighttime travel")
    else:
        reasons.append("Lower risk due to daytime travel hours")

    if distance_m > 5000:
        reasons.append("Higher exposure risk due to long distance route")
    else:
        reasons.append("Safer due to shorter exposure distance")

    speed = distance_m / duration_s if duration_s > 0 else 0
    if speed > 10:
        reasons.append("Higher risk due to low traffic conditions (fast route)")
    else:
        reasons.append("Reduced risk due to moderate traffic flow")

    if duration_s < 600 and speed > 8:
        reasons.append("Elevated isolation risk on fast, short route")
    else:
        reasons.append("Safer due to longer exposure time with more activity")

    return reasons


def get_safety_label(risk_pct):
    """Convert risk percentage to safety label."""
    if risk_pct < 40:
        return "Safe"
    elif risk_pct <= 70:
        return "Moderate"
    else:
        return "Risky"


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/analyze", methods=["POST"])
def analyze():
    data = request.get_json()
    api_key = data.get("api_key", "").strip()
    start = data.get("start")
    end = data.get("end")

    if not api_key:
        return jsonify({"error": "OpenRouteService API key is required."}), 400
    if not start or not end:
        return jsonify({"error": "Start and end coordinates are required."}), 400

    try:
        start_coords = [float(start["lng"]), float(start["lat"])]
        end_coords = [float(end["lng"]), float(end["lat"])]
    except (KeyError, ValueError):
        return jsonify({"error": "Invalid coordinates provided."}), 400

    try:
        routes = fetch_routes(api_key, start_coords, end_coords)
    except requests.exceptions.HTTPError as e:
        return jsonify({"error": f"ORS API error: {str(e)}"}), 502
    except requests.exceptions.Timeout:
        return jsonify({"error": "Request timed out. Please try again."}), 504
    except Exception as e:
        return jsonify({"error": f"Failed to fetch routes: {str(e)}"}), 500

    if not routes:
        return jsonify({"error": "No routes found between the given locations."}), 404

    analyzed = []
    for i, route in enumerate(routes[:3]):
        summary = route.get("summary", {})
        distance_m = summary.get("distance", 0)
        duration_s = summary.get("duration", 0)

        risk = calculate_risk(distance_m, duration_s)
        risk_pct = round(risk * 100, 1)
        label = get_safety_label(risk_pct)
        reasons = generate_explanation(distance_m, duration_s, risk)

        analyzed.append({
            "index": i + 1,
            "distance_km": round(distance_m / 1000, 2),
            "duration_min": round(duration_s / 60, 1),
            "risk_score": risk,
            "risk_pct": risk_pct,
            "label": label,
            "reasons": reasons
        })

    analyzed.sort(key=lambda x: x["risk_score"])
    analyzed[0]["recommended"] = True

    return jsonify({"routes": analyzed})


if __name__ == "__main__":
    app.run(debug=True, port=5000)
