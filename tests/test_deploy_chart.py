import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'deploy-pi.ps1'

class DeployChartTest(unittest.TestCase):
    def run_deploy(self, local=False, unavailable=False):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'kube').write_text('config')
            (root / 'chart').mkdir()
            (root / 'chart' / 'Chart.yaml').write_text('name: application')
            manifest = {'schemaVersion': 1, 'source': {'repository': 'hehmde-lab/gugum', 'sha': 'a'*40}, 'release': 'run-1-1', 'components': {name: {'repository': 'ghcr.io/hehmde-lab/gugum/' + name, 'digest': 'sha256:' + 'b'*64} for name in ('backend', 'frontend')}}
            (root / 'release.json').write_text(json.dumps(manifest))
            wrapper = root / 'run.ps1'
            wrapper.write_text(r'''
param($Script, $Root, $Local, $Unavailable)
function global:helm {
  Add-Content -LiteralPath "$Root/helm.log" -Value ($args -join '|')
  if ($args[0] -eq 'show') {
    if ($Unavailable -eq 'yes') { $global:LASTEXITCODE = 1; return }
    $global:LASTEXITCODE = 0
    'version: 0.1.1'
    return
  }
  $global:LASTEXITCODE = 0
}
function global:kubectl { $global:LASTEXITCODE = 0 }
$parameters = @{ ReleaseManifest = "$Root/release.json"; Kubeconfig = "$Root/kube" }
if ($Local -eq 'yes') { $parameters.PlatformChart = "$Root/chart" }
& $Script @parameters
''')
            result = subprocess.run(['pwsh', '-NoProfile', '-NonInteractive', '-File', str(wrapper), str(SCRIPT), str(root), 'yes' if local else 'no', 'yes' if unavailable else 'no'], capture_output=True, text=True)
            log = (root / 'helm.log').read_text() if (root / 'helm.log').exists() else ''
            return result, log

    def test_oci_version_and_image_digests(self):
        result, log = self.run_deploy()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('show|chart|oci://ghcr.io/hehmde-lab/home-platform/charts/application', log)
        self.assertIn('--version|0.1.1', log)
        self.assertIn('components.backend.image.digest=sha256:' + 'b'*64, log)
        self.assertIn('platform-values.yaml', log)

    def test_registry_failure_does_not_upgrade(self):
        result, log = self.run_deploy(unavailable=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn('upgrade', log)

    def test_local_chart_override(self):
        result, log = self.run_deploy(local=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn('show|chart', log)
        self.assertNotIn('--version', log)

if __name__ == '__main__':
    unittest.main()
