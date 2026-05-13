from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routers.upload import router as upload_router

app = FastAPI(
    title="Upload Service",
    description="Event log upload, parsing, and storage",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(upload_router, prefix="/logs", tags=["Event Logs"])


@app.get("/health")
def health():
    return {"status": "ok", "service": "upload-service"}
