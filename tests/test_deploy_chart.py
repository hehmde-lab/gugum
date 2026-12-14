"""Verify the application-owned configuration against a local provider chart."""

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
        cmd = [
            "helm",
            "template",
            "gugum",
            str(PROVIDER / "helm/application"),
            "--namespace",
            "gugum",
            "-f",
            str(ROOT / "platform-values.yaml"),
            "--set",
            "gateway.registration.enabled=false,gateway.automaticReconciliation=false,platformBootstrap.enabled=false",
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

    def test_restricted_credentials_only_in_backend(self):
        backend = self.containers["gugum-backend"]
        secrets = {
            entry["name"]: entry["valueFrom"]["secretKeyRef"]["name"]
            for entry in backend["env"]
            if "secretKeyRef" in entry.get("valueFrom", {})
        }
        self.assertEqual(
            secrets,
            {
                key: "gugum-platform-secret"
                for key in (
                    "SPRING_DATASOURCE_USERNAME",
                    "SPRING_DATASOURCE_PASSWORD",
                    "GUGUM_MEDIA_ACCESS_KEY",
                    "GUGUM_MEDIA_SECRET_KEY",
                )
            },
        )
        self.assertNotIn("secretRef", str(backend.get("envFrom", [])))
        self.assertNotIn("secret", str(self.containers["gugum-frontend"]).lower())

    def test_provisioning_without_public_routes(self):
        jobs = {r["metadata"]["name"] for r in self.resources if r["kind"] == "Job"}
        self.assertTrue(
            {"gugum-credentials-1", "gugum-postgres-1", "gugum-silo-1"} <= jobs
        )
        self.assertFalse({"HTTPRoute", "Ingress"} & {r["kind"] for r in self.resources})
