# Kubernetes local run guide

This directory contains manifests for running Gugum locally with Kubernetes.

## Prerequisites
- Docker
- kind
- kubectl

## Quick start
1. Create a local cluster:
   `kind create cluster --name gugum`
2. Load the backend image into the cluster:
   `kind load docker-image gugum-backend:latest --name gugum`
3. Apply the manifests:
   `kubectl apply -f k8s/`
4. Check the pods:
   `kubectl get pods -n gugum`
5. Access the backend through ingress:
   `curl --resolve gugum.local:80:127.0.0.1 http://gugum.local/api/health`
6. If you want browser access, add this line to your hosts file:
   `127.0.0.1 gugum.local`
