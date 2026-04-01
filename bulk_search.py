#!/usr/bin/env python3
import argparse
import json
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Dict, List
from urllib import error, request


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Mass calls to local /api/search with result export."
    )
    parser.add_argument(
        "--url",
        default="http://localhost:3000/api/search",
        help="Search endpoint URL",
    )
    parser.add_argument(
        "--vin",
        default="NMTBZ3BE00R054354",
        help="VIN number",
    )
    parser.add_argument(
        "--registration",
        default="DW7KF26",
        help="Registration number",
    )
    parser.add_argument(
        "--first-registration-date",
        default="2020-09-01",
        help="First registration date",
    )
    parser.add_argument(
        "--count",
        type=int,
        default=100,
        help="Total requests to execute",
    )
    parser.add_argument(
        "--concurrency",
        type=int,
        default=10,
        help="Number of parallel workers",
    )
    parser.add_argument(
        "--timeout-seconds",
        type=float,
        default=20.0,
        help="HTTP timeout per request",
    )
    parser.add_argument(
        "--submit-delay-ms",
        type=int,
        default=0,
        help="Delay between task submissions in milliseconds",
    )
    parser.add_argument(
        "--output",
        default="bulk_search_results.json",
        help="Output file path",
    )
    return parser.parse_args()


def http_post_json(url: str, payload: Dict[str, Any], timeout: float) -> Dict[str, Any]:
    body = json.dumps(payload).encode("utf-8")
    req = request.Request(
        url=url,
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with request.urlopen(req, timeout=timeout) as response:
        content = response.read().decode("utf-8")
        return {"status": response.status, "body": content}


def execute_one(
    request_number: int, url: str, payload: Dict[str, Any], timeout: float
) -> Dict[str, Any]:
    started = time.time()
    started_ms = int(started * 1000)
    result: Dict[str, Any] = {
        "request_number": request_number,
        "started_at_ms": started_ms,
        "ended_at_ms": None,
        "elapsed_ms": None,
        "http_status": 0,
        "ok": False,
        "error_type": None,
        "error_message": None,
        "upstream_statuses": None,
    }

    try:
        response = http_post_json(url=url, payload=payload, timeout=timeout)
        status_code = int(response["status"])
        response_text = str(response["body"])
    except error.HTTPError as exc:
        status_code = int(exc.code)
        response_text = exc.read().decode("utf-8", errors="replace")
    except Exception as exc:  # pylint: disable=broad-except
        ended = time.time()
        result["ended_at_ms"] = int(ended * 1000)
        result["elapsed_ms"] = int((ended - started) * 1000)
        result["error_type"] = "NETWORK_ERROR"
        result["error_message"] = str(exc)
        return result

    parsed = None
    try:
        parsed = json.loads(response_text)
    except json.JSONDecodeError:
        parsed = None

    ended = time.time()
    result["ended_at_ms"] = int(ended * 1000)
    result["elapsed_ms"] = int((ended - started) * 1000)
    result["http_status"] = status_code

    if isinstance(parsed, dict):
        result["ok"] = bool(parsed.get("ok"))
        result["error_type"] = parsed.get("errorType")
        error_obj = parsed.get("error")
        if isinstance(error_obj, dict):
            result["error_message"] = error_obj.get("message")

        search_results = parsed.get("results")
        if isinstance(search_results, dict):
            result["upstream_statuses"] = {
                key: bool(value.get("ok")) if isinstance(value, dict) else None
                for key, value in search_results.items()
            }
    else:
        result["error_type"] = "NON_JSON_RESPONSE"
        result["error_message"] = response_text[:400]

    return result


def build_summary(results: List[Dict[str, Any]], started: float, ended: float) -> Dict[str, Any]:
    total = len(results)
    ok_count = sum(1 for row in results if row.get("ok"))
    fail_count = total - ok_count
    elapsed_values = [int(row["elapsed_ms"]) for row in results if row.get("elapsed_ms") is not None]
    elapsed_values.sort()

    error_counter: Counter[str] = Counter()
    for row in results:
        if row.get("ok"):
            continue
        key = row.get("error_type") or f"HTTP_{row.get('http_status', 0)}"
        error_counter[str(key)] += 1

    first_failure = next((row for row in results if not row.get("ok")), None)
    return {
        "total_requests": total,
        "ok_count": ok_count,
        "fail_count": fail_count,
        "success_rate_pct": round((ok_count / total) * 100, 2) if total else 0.0,
        "duration_ms": int((ended - started) * 1000),
        "avg_latency_ms": round(sum(elapsed_values) / len(elapsed_values), 2)
        if elapsed_values
        else None,
        "p95_latency_ms": elapsed_values[max(int(len(elapsed_values) * 0.95) - 1, 0)]
        if elapsed_values
        else None,
        "first_failure": first_failure,
        "error_breakdown": dict(error_counter),
    }


def main() -> None:
    args = parse_args()
    payload = {
        "VINNumber": args.vin,
        "registrationNumber": args.registration,
        "firstRegistrationDate": args.first_registration_date,
    }

    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    print(
        f"Starting run: count={args.count}, concurrency={args.concurrency}, "
        f"url={args.url}, output={output_path}"
    )
    started = time.time()
    results: List[Dict[str, Any]] = []

    with ThreadPoolExecutor(max_workers=args.concurrency) as executor:
        futures = []
        for i in range(1, args.count + 1):
            futures.append(
                executor.submit(
                    execute_one, i, args.url, payload, float(args.timeout_seconds)
                )
            )
            if args.submit_delay_ms > 0:
                time.sleep(args.submit_delay_ms / 1000.0)

        for future in as_completed(futures):
            results.append(future.result())

    results.sort(key=lambda row: int(row["request_number"]))
    ended = time.time()
    summary = build_summary(results, started, ended)

    output_payload = {
        "config": {
            "url": args.url,
            "count": args.count,
            "concurrency": args.concurrency,
            "timeout_seconds": args.timeout_seconds,
            "submit_delay_ms": args.submit_delay_ms,
            "payload": payload,
        },
        "summary": summary,
        "results": results,
    }

    output_path.write_text(
        json.dumps(output_payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print("Done.")
    print(f"Saved report: {output_path.resolve()}")
    print(
        f"Summary: ok={summary['ok_count']}/{summary['total_requests']} "
        f"({summary['success_rate_pct']}%), duration={summary['duration_ms']} ms"
    )


if __name__ == "__main__":
    main()
