{{- define "gugum.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "gugum.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- include "gugum.name" . }}
{{- end }}
{{- end }}

{{- define "gugum.labels" -}}
app.kubernetes.io/name: {{ include "gugum.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
{{- end }}

{{- define "gugum.backendName" -}}
{{ include "gugum.fullname" . }}-backend
{{- end }}

{{- define "gugum.frontendName" -}}
{{ include "gugum.fullname" . }}-frontend
{{- end }}
