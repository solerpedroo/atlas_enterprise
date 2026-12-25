import json
import os
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import pika
import psycopg
from fastapi import FastAPI, HTTPException, Response
from pika.exceptions import AMQPError
from prometheus_client import CONTENT_TYPE_LATEST, Counter, generate_latest
from psycopg.types.json import Jsonb
from pydantic import ValidationError

from .cargo_events import CargoRequest, arrange
from .jobs import Request, compute
from .material_events import MaterialRequest, plan
from .picking_events import PickRequest, route
from .planning_events import PlanningRequest, plan_integrated
from .quay_events import QuayRequest, arrange_quay
from .route_events import RouteRequest, itinerary
from .schedule_events import ScheduleRequest, program
from .simulation_events import SimulationRequest, simulate_scenario
from .yard_events import YardRequest, arrange_yard

ready = threading.Event()
completed = Counter("atlas_engine_published", "Confirmed results")


def persist(
    db: psycopg.Connection[Any],
    request: Request
    | MaterialRequest
    | ScheduleRequest
    | PickRequest
    | CargoRequest
    | QuayRequest
    | YardRequest
    | PlanningRequest
    | SimulationRequest
    | RouteRequest,
) -> bytes:
    with db.transaction():
        existing = db.execute(
            "select response::text from engine_inbox where event_id=%s and tenant_id=%s and job_id=%s",
            (request.eventId, request.tenantId, request.aggregateId),
        ).fetchone()
        if existing:
            return str(existing[0]).encode()
        result = (
            arrange_quay(request)
            if isinstance(request, QuayRequest)
            else arrange_yard(request)
            if isinstance(request, YardRequest)
            else plan_integrated(request)
            if isinstance(request, PlanningRequest)
            else simulate_scenario(request)
            if isinstance(request, SimulationRequest)
            else itinerary(request)
            if isinstance(request, RouteRequest)
            else arrange(request)
            if isinstance(request, CargoRequest)
            else route(request)
            if isinstance(request, PickRequest)
            else program(request)
            if isinstance(request, ScheduleRequest)
            else plan(request)
            if isinstance(request, MaterialRequest)
            else compute(request)
        )
        db.execute(
            "insert into engine_inbox(event_id,tenant_id,job_id,response) values(%s,%s,%s,%s) on conflict do nothing",
            (
                request.eventId,
                request.tenantId,
                request.aggregateId,
                Jsonb(result.model_dump(mode="json")),
            ),
        )
        row = db.execute(
            "select response::text from engine_inbox where event_id=%s and tenant_id=%s and job_id=%s",
            (request.eventId, request.tenantId, request.aggregateId),
        ).fetchone()
        if not row:
            raise ValueError("invalid replay")
        return str(row[0]).encode()


def consume(stop: threading.Event) -> None:
    while not stop.is_set():
        try:
            params = pika.ConnectionParameters(
                host="broker",
                credentials=pika.PlainCredentials(
                    "atlas", os.environ["BROKER_PASSWORD"]
                ),
                heartbeat=90,
                blocked_connection_timeout=8,
            )
            with (
                psycopg.connect(
                    host="db",
                    dbname="results",
                    user="engine",
                    password=os.environ["ENGINE_PASSWORD"],
                    connect_timeout=4,
                    autocommit=True,
                ) as db,
                pika.BlockingConnection(params) as conn,
            ):
                channel = conn.channel()
                channel.confirm_delivery()
                channel.queue_declare(queue="atlas.request", passive=True)
                while not stop.is_set():
                    method, _, body = channel.basic_get("atlas.request", auto_ack=False)
                    if method is None:
                        ready.set()
                        conn.sleep(0.25)
                        continue
                    if method.delivery_tag is None:
                        raise RuntimeError("missing delivery tag")
                    try:
                        if body is None or len(body) > 2_200_000:
                            raise ValueError("oversize")
                        request: (
                            Request
                            | MaterialRequest
                            | ScheduleRequest
                            | PickRequest
                            | CargoRequest
                            | QuayRequest
                            | YardRequest
                            | PlanningRequest
                            | SimulationRequest
                            | RouteRequest
                        )
                        raw = json.loads(body)
                        if (
                            isinstance(raw, dict)
                            and raw.get("type") == "MaterialRequested"
                        ):
                            request = MaterialRequest.model_validate_json(body)
                        elif (
                            isinstance(raw, dict)
                            and raw.get("type") == "ScheduleRequested"
                        ):
                            request = ScheduleRequest.model_validate_json(body)
                        elif (
                            isinstance(raw, dict)
                            and raw.get("type") == "PickingRequested"
                        ):
                            request = PickRequest.model_validate_json(body)
                        elif (
                            isinstance(raw, dict)
                            and raw.get("type") == "CargoRequested"
                        ):
                            request = CargoRequest.model_validate_json(body)
                        elif (
                            isinstance(raw, dict)
                            and raw.get("type") == "RouteRequested"
                        ):
                            request = RouteRequest.model_validate_json(body)
                        elif (
                            isinstance(raw, dict) and raw.get("type") == "QuayRequested"
                        ):
                            request = QuayRequest.model_validate_json(body)
                        elif (
                            isinstance(raw, dict) and raw.get("type") == "YardRequested"
                        ):
                            request = YardRequest.model_validate_json(body)
                        elif (
                            isinstance(raw, dict)
                            and raw.get("type") == "PlanningRequested"
                        ):
                            request = PlanningRequest.model_validate_json(body)
                        elif (
                            isinstance(raw, dict)
                            and raw.get("type") == "SimulationRequested"
                        ):
                            request = SimulationRequest.model_validate_json(body)
                        elif len(body) <= 16384:
                            request = Request.model_validate_json(body)
                        else:
                            raise ValueError("oversize diagnostic")
                        response = persist(db, request)
                    except (ValidationError, ValueError, RecursionError):
                        channel.basic_reject(method.delivery_tag, requeue=False)
                        print(json.dumps({"event": "rejected"}), flush=True)
                        continue
                    channel.basic_publish(
                        exchange="",
                        routing_key="atlas.material.result"
                        if isinstance(request, MaterialRequest)
                        else "atlas.schedule.result"
                        if isinstance(request, ScheduleRequest)
                        else "atlas.picking.result"
                        if isinstance(request, PickRequest)
                        else "atlas.cargo.result"
                        if isinstance(request, CargoRequest)
                        else "atlas.route.result"
                        if isinstance(request, RouteRequest)
                        else "atlas.quay.result"
                        if isinstance(request, QuayRequest)
                        else "atlas.yard.result"
                        if isinstance(request, YardRequest)
                        else "atlas.planning.result"
                        if isinstance(request, PlanningRequest)
                        else "atlas.simulation.result"
                        if isinstance(request, SimulationRequest)
                        else "atlas.result",
                        body=response,
                        mandatory=True,
                        properties=pika.BasicProperties(
                            content_type="application/json", delivery_mode=2
                        ),
                    )
                    channel.basic_ack(method.delivery_tag)
                    completed.inc()
                    print(
                        json.dumps(
                            {
                                "job": str(request.aggregateId),
                                "correlationId": str(request.correlationId),
                                "event": "published",
                            }
                        ),
                        flush=True,
                    )
        except (
            AMQPError,
            psycopg.Error,
            OSError,
            RuntimeError,
        ) as error:
            ready.clear()
            print(
                json.dumps({"event": "reconnect", "reason": type(error).__name__}),
                flush=True,
            )
            stop.wait(3)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    stop = threading.Event()
    worker = threading.Thread(target=consume, args=(stop,), daemon=True)
    worker.start()
    yield
    stop.set()
    worker.join(5)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None)


@app.get("/health/live")
def live() -> dict[str, str]:
    return {"status": "UP"}


@app.get("/health/ready")
def readiness() -> dict[str, str]:
    if not ready.is_set():
        raise HTTPException(status_code=503)
    return live()


@app.get("/metrics")
def metrics() -> Response:
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)
