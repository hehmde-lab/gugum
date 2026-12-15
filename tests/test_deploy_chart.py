"""Verify the application-owned configuration against a local provider chart."""

import json
import os
from pathlib import Path
import subprocess
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[1]
PROVIDER = Path(os.environ.get("LAB_PLATFORM_ROOT", ROOT.parent / "home-platform"))


class ApplicationChartTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.digests = {
            "backend": "sha256:" + "a" * 64,
            "frontend": "sha256:" + "b" * 64,
        }
        values = ROOT / "platform-values.yaml"
        backend = yaml.safe_load(values.read_text())["components"]["backend"]
        # Keep all application requirements except the protected cluster lookup.
        uses = backend["config"]["uses"].copy()
        uses.remove("bootstrap")
        cmd = [
            "helm",
            "template",
            "gugum",
            str(PROVIDER / "helm/application"),
            "--namespace",
            "gugum",
            "-f",
            str(values),
            "--set",
            "gateway.registration.enabled=false",
            "--set-json",
            f"components.backend.config.uses={json.dumps(uses)}",
            "--set-string",
            "gateway.origin=https://example.example.ts.net",
        ]
        for component, digest in cls.digests.items():
            cmd.extend(
                ["--set-string", f"components.{component}.image.digest={digest}"]
            )
        raw = subprocess.run(cmd, capture_output=True, check=True, text=True).stdout
        cls.resources = [resource for resource in yaml.safe_load_all(raw) if resource]
        cls.containers = {
            obj["metadata"]["name"]: obj["spec"]["template"]["spec"]["containers"][0]
            for obj in cls.resources
            if obj["kind"] == "Deployment"
        }

    def test_pinned_release_images(self):
        self.assertEqual(set(self.containers), {"gugum-backend", "gugum-frontend"})
        for component, digest in self.digests.items():
            self.assertEqual(
                self.containers["gugum-" + component]["image"],
                f"ghcr.io/hehmde-lab/gugum/{component}@{digest}",
            )

    def test_non_root_workloads_use_their_image_users(self):
        for name, container in self.containers.items():
            with self.subTest(component=name):
                security = container["securityContext"]
                self.assertIs(security["runAsNonRoot"], True)
                self.assertNotIn("runAsUser", security)
                self.assertFalse(security["allowPrivilegeEscalation"])
                self.assertEqual(security["capabilities"]["drop"], ["ALL"])

    def test_restricted_credentials_only_in_backend(self):
        backend = self.containers["gugum-backend"]
        secrets = {
            entry["name"]: entry["valueFrom"]["secretKeyRef"]
            for entry in backend["env"]
            if "secretKeyRef" in entry.get("valueFrom", {})
        }
        self.assertEqual(
            secrets,
            {
                key: {"name": "gugum-platform-secret", "key": key}
                for key in (
                    "POSTGRES_USERNAME",
                    "POSTGRES_PASSWORD",
                    "SILO_ACCESS_KEY",
                    "SILO_SECRET_KEY",
                )
            },
        )
        self.assertNotIn("envFrom", backend)
        frontend = self.containers["gugum-frontend"]
        self.assertNotIn("env", frontend)
        self.assertNotIn("envFrom", frontend)

    def test_backend_receives_platform_endpoints(self):
        env = self.containers["gugum-backend"]["env"]
        origin = "https://example.example.ts.net"
        self.assertEqual(
            {item["name"]: item["value"] for item in env if "value" in item},
            {
                "SPRING_PROFILES_ACTIVE": "k8s,platform",
                "POSTGRES_URL": "postgresql://postgres.platform.svc.cluster.local:5432/gugum",
                "SILO_ENDPOINT": "http://silo.platform.svc.cluster.local:9000",
                "SILO_BUCKET": "gugum-media",
                "PUBLIC_ORIGIN": origin,
                "LOGOUT_URL": origin + "/outpost.goauthentik.io/sign_out",
                "MEDIA_PUBLIC_ENDPOINTS": origin,
                "MEDIA_PUBLIC_PATH_PREFIX": "/signed-media/gugum",
            },
        )

    def test_postgres_job_uses_app_database(self):
        job = next(
            obj
            for obj in self.resources
            if obj["kind"] == "Job" and obj["metadata"]["name"] == "gugum-postgres-1"
        )
        [provision] = job["spec"]["template"]["spec"]["containers"]
        env = {item["name"]: item.get("value") for item in provision["env"]}
        self.assertEqual(env["DATABASE"], "gugum")
        self.assertEqual(env["USERNAME"], "gugum_app")

    def test_data_services_only_allow_backend(self):
        policies = {
            r["metadata"]["name"]: r["spec"]
            for r in self.resources
            if r["kind"] == "NetworkPolicy"
        }
        for service in ("postgres", "silo"):
            policy = policies[f"gugum-{service}-access"]
            [source] = policy["ingress"][0]["from"]
            labels = source["podSelector"]["matchLabels"]
            self.assertEqual(labels["app.kubernetes.io/component"], "backend")

    def test_provisioning_without_public_routes(self):
        jobs = {r["metadata"]["name"] for r in self.resources if r["kind"] == "Job"}
        self.assertTrue(
            {"gugum-credentials-1", "gugum-postgres-1", "gugum-silo-1"} <= jobs
        )
        self.assertFalse({"HTTPRoute", "Ingress"} & {r["kind"] for r in self.resources})
