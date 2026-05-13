from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routers.assistant import router as assistant_router
from routers.results import router as results_router

app = FastAPI(
    title="Results Service",
    description="Query results, export data, and retrieve visualizations",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(results_router, prefix="/results", tags=["Results"])
app.include_router(assistant_router, prefix="/ai", tags=["AI Assistant"])


@app.get("/health")
def health():
    return {"status": "ok", "service": "results-service"}
