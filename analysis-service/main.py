from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routers.jobs import router as jobs_router

app = FastAPI(
    title="Analysis Service",
    description="Trigger and manage process mining analysis jobs",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(jobs_router, prefix="/jobs", tags=["Analysis Jobs"])


@app.get("/health")
def health():
    return {"status": "ok", "service": "analysis-service"}
