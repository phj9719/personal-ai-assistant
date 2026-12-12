FROM python:3.11-slim
WORKDIR /app
RUN --mount=type=cache,target=/root/.cache/pip --mount=type=secret,id=pip_ca \
    if [ -f /run/secrets/pip_ca ]; then export PIP_CERT=/run/secrets/pip_ca; fi; \
    pip install faster-whisper==1.2.1
COPY server.py .
ENV HF_HOME=/models PYTHONUNBUFFERED=1
CMD ["python", "server.py"]
