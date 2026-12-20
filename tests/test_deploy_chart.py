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
            "face-recognition": "sha256:" + "c" * 64,
        }
        values = ROOT / "platform-values.yaml"
        declaration = yaml.safe_load(values.read_text())
        cls.components = declaration["components"]
        cls.gateway = declaration["gateway"]
        backend = cls.components["backend"]
        # Offline workload rendering excludes registration and its mobile client.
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
            "gateway.registration.enabled=false,gateway.mobile.enabled=false",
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

        [cls.cron] = [obj for obj in cls.resources if obj["kind"] == "CronJob"]
        cls.pod = cls.cron["spec"]["jobTemplate"]["spec"]["template"]["spec"]
        [cls.worker] = cls.pod["containers"]
        cls.containers[cls.cron["metadata"]["name"]] = cls.worker

    def test_mobile_defaults_to_the_backend_api(self):
        self.assertIs(self.gateway["mobile"]["enabled"], True)
        self.assertIs(self.gateway["registration"]["enabled"], True)
        apis = [r for r in self.gateway["routes"] if r["type"] == "api"]
        self.assertEqual(
            apis, [{"path": "/api", "component": "backend", "type": "api"}]
        )

    def test_pinned_release_images(self):
        self.assertEqual(
            set(self.containers), {"gugum-" + name for name in self.digests}
        )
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

    def test_restricted_credentials(self):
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
        worker_keys = {
            entry["name"]: entry["valueFrom"]["secretKeyRef"]
            for entry in self.worker["env"]
            if "valueFrom" in entry
        }
        self.assertEqual(worker_keys, secrets)
        self.assertNotIn("envFrom", self.worker)
        self.assertFalse(
            {
                "PUBLIC_ORIGIN",
                "MEDIA_PUBLIC_ENDPOINTS",
                "BOOTSTRAP_OWNER_SUBJECT",
                "FACE_EMBEDDING_KEY",
            }
            & {e["name"] for e in self.worker["env"]}
        )

    def test_worker_opts_in_but_offline_render_grants_no_manual_runs(self):
        cron = self.components["face-recognition"]["cronJob"]
        self.assertIs(cron["allowManualRun"], True)
        self.assertNotIn(
            "home-platform.hehmde.dev/manual-run",
            self.cron["metadata"].get("annotations", {}),
        )
        for obj in self.resources:
            if obj["kind"] in ("Role", "ClusterRole"):
                for rule in obj["rules"]:
                    if "jobs" in rule["resources"]:
                        self.assertNotIn("create", rule["verbs"])

    def test_one_shot_worker_has_no_service_or_probes(self):
        spec = self.cron["spec"]
        self.assertEqual(spec["schedule"], "0 3 * * *")
        self.assertEqual(spec["timeZone"], "Etc/UTC")
        self.assertEqual(spec["concurrencyPolicy"], "Forbid")
        env = {e["name"]: e.get("value") for e in self.worker["env"]}
        self.assertEqual(env["FACE_SUGGESTIONS_ENABLED"], "true")
        self.assertEqual(spec["startingDeadlineSeconds"], 900)
        job = spec["jobTemplate"]["spec"]
        self.assertEqual(job["activeDeadlineSeconds"], 3600)
        self.assertEqual(job["backoffLimit"], 0)
        self.assertEqual(self.pod["restartPolicy"], "Never")
        self.assertFalse(self.pod["automountServiceAccountToken"])
        self.assertEqual(
            self.worker["resources"]["limits"], {"cpu": "2", "memory": "1Gi"}
        )
        self.assertFalse(
            {"ports", "livenessProbe", "readinessProbe"} & self.worker.keys()
        )
        self.assertFalse(
            any(
                obj["kind"] in ("Deployment", "Service")
                and obj["metadata"]["name"] == "gugum-face-recognition"
                for obj in self.resources
            )
        )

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

    def test_data_services_only_allow_backend_and_worker(self):
        policies = {
            r["metadata"]["name"]: r["spec"]
            for r in self.resources
            if r["kind"] == "NetworkPolicy"
        }
        for service in ("postgres", "silo"):
            policy = policies[f"gugum-{service}-access"]
            sources = policy["ingress"][0]["from"]
            self.assertEqual(
                {
                    source["podSelector"]["matchLabels"]["app.kubernetes.io/component"]
                    for source in sources
                },
                {"backend", "face-recognition"},
            )

    def test_provisioning_without_public_routes(self):
        jobs = {r["metadata"]["name"] for r in self.resources if r["kind"] == "Job"}
        self.assertTrue(
            {"gugum-credentials-1", "gugum-postgres-1", "gugum-silo-1"} <= jobs
        )
        self.assertFalse(
            {"HTTPRoute", "Ingress", "IngressRoute"}
            & {r["kind"] for r in self.resources}
        )
