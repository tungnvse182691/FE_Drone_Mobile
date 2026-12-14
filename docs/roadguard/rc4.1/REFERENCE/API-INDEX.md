# Tra cứu 347 thao tác BE · 355e70da

Mỗi mã be_ là mã tra cứu của bộ này. Cột RC4 chỉ biểu thị trùng phương thức và đường dẫn. Phân quyền phụ thuộc từng hành động.

## Phiên và bảo mật

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| POST | `/api/v1/auth/android/login` | Auth |  |
| POST | `/api/v1/auth/android/refresh` | Auth |  |
| POST | `/api/v1/auth/change-password` | Auth |  |
| POST | `/api/v1/auth/forced-password-change` | Auth |  |
| POST | `/api/v1/auth/login` | Auth |  |
| POST | `/api/v1/auth/logout` | Auth |  |
| POST | `/api/v1/auth/password-recovery-requests` | Auth |  |
| POST | `/api/v1/auth/refresh` | Auth |  |
| POST | `/api/v1/auth/reporter-registrations` | ReporterRegistrations |  |
| POST | `/api/v1/auth/reporter-registrations/resend` | ReporterRegistrations |  |
| POST | `/api/v1/auth/reporter-registrations/verify` | ReporterRegistrations |  |
| POST | `/api/v1/auth/reporter/password-reset/confirm` | ReporterPasswordReset |  |
| POST | `/api/v1/auth/reporter/password-reset/request` | ReporterPasswordReset |  |
| GET | `/api/v1/auth/web/csrf` | WebAuth |  |
| POST | `/api/v1/auth/web/login` | WebAuth |  |
| POST | `/api/v1/auth/web/logout` | WebAuth |  |
| POST | `/api/v1/auth/web/renew` | WebAuth |  |
| GET | `/api/v1/auth/web/session` | WebAuth |  |
| POST | `/api/v1/invitations` | Invitations |  |
| POST | `/api/v1/invitations/accept` | Invitations |  |
| POST | `/api/v1/invitations/preview` | Invitations |  |

## Nhân sự và hồ sơ

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| POST | `/api/v1/admin/users/{userId}/password-reset` | AdminUsers |  |
| GET | `/api/v1/me` | Me |  |
| PATCH | `/api/v1/me` | Me |  |
| GET | `/api/v1/me/phone-number` | Me |  |
| PATCH | `/api/v1/me/phone-number` | Me |  |
| GET | `/api/v1/profile` | Profile |  |
| PUT | `/api/v1/profile` | Profile |  |
| GET | `/api/v1/projects/{projectId}/members` | StaffDirectory |  |
| POST | `/api/v1/projects/{projectId}/members` | StaffDirectory |  |
| GET | `/api/v1/projects/{projectId}/members/eligible` | StaffDirectory |  |
| GET | `/api/v1/projects/{projectId}/primary-project-manager` | StaffDirectory |  |
| GET | `/api/v1/users` | StaffDirectory |  |
| GET | `/api/v1/users/{userId}` | Users |  |
| PATCH | `/api/v1/users/{userId}` | Users |  |
| POST | `/api/v1/users/{userId}/password-reset` | Users |  |
| PATCH | `/api/v1/users/{userId}/phone-number` | Users |  |

## Dự án và bảo hành

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| GET | `/api/v1/projects` | Projects |  |
| POST | `/api/v1/projects` | Projects |  |
| PUT | `/api/v1/projects/{projectId}` | Projects |  |
| GET | `/api/v1/projects/{projectId}/handover-documents` | RoadCoverage |  |
| POST | `/api/v1/projects/{projectId}/handover-documents` | RoadCoverage |  |
| GET | `/api/v1/projects/{projectId}/lifecycle` | ProjectLifecycle |  |
| POST | `/api/v1/projects/{projectId}/lifecycle/renewed-handling-scope` | ProjectLifecycle |  |
| POST | `/api/v1/projects/{projectId}/lifecycle/{command}` | ProjectLifecycle |  |
| PUT | `/api/v1/projects/{projectId}/primary-project-manager` | Projects |  |
| GET | `/api/v1/projects/{projectId}/road-coverage` | RoadCoverage |  |
| POST | `/api/v1/projects/{projectId}/road-coverage` | RoadCoverage |  |
| POST | `/api/v1/projects/{projectId}/road-sections` | ProjectRoadSections |  |
| POST | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/versions` | ProjectRoadSections |  |
| POST | `/api/v1/projects/{projectId}/warranties` | ProjectWarranties |  |
| GET | `/api/v1/projects/{projectId}/work-package` | ProjectWorkPackages |  |

## Bản đồ và kết cấu

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| GET | `/api/v1/projects/{projectId}/crs-profiles` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/crs-profiles` | GeometryWorkflow |  |
| GET | `/api/v1/projects/{projectId}/crs-profiles/{profileId}` | GeometryWorkflow |  |
| GET | `/api/v1/projects/{projectId}/geometry-location-impacts` | PavementWorkflow |  |
| POST | `/api/v1/projects/{projectId}/geometry-location-impacts` | PavementWorkflow |  |
| GET | `/api/v1/projects/{projectId}/geometry-location-impacts/{impactId}` | PavementWorkflow |  |
| POST | `/api/v1/projects/{projectId}/geometry-location-impacts/{impactId}/decisions` | PavementWorkflow |  |
| POST | `/api/v1/projects/{projectId}/geometry-map-publications` | PavementWorkflow |  |
| GET | `/api/v1/projects/{projectId}/geometry-map-publications/{publicationId}` | PavementWorkflow |  |
| GET | `/api/v1/projects/{projectId}/geometry-map-publications/{publicationId}/layers/{layer}` | PavementWorkflow |  |
| GET | `/api/v1/projects/{projectId}/geometry-package` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/pavement-layouts/as-built` | PavementWorkflow |  |
| GET | `/api/v1/projects/{projectId}/pavement-layouts/{layoutId}` | PavementWorkflow |  |
| POST | `/api/v1/projects/{projectId}/road-geometry-drafts` | GeometryWorkflow |  |
| GET | `/api/v1/projects/{projectId}/road-geometry-drafts/{draftId}` | GeometryWorkflow |  |
| PUT | `/api/v1/projects/{projectId}/road-geometry-drafts/{draftId}` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/road-geometry-drafts/{draftId}/confirm` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/road-geometry-drafts/{draftId}/preview` | GeometryWorkflow |  |
| GET | `/api/v1/projects/{projectId}/road-geometry-drafts/{draftId}/readiness` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/road-geometry-drafts/{draftId}/reject` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/road-geometry-drafts/{draftId}/submit` | GeometryWorkflow |  |
| GET | `/api/v1/projects/{projectId}/road-geometry-submission` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/geometry-drafts` | GeometryWorkflow |  |
| GET | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/geometry-drafts/{draftId}` | GeometryWorkflow |  |
| PUT | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/geometry-drafts/{draftId}` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/geometry-drafts/{draftId}/confirm` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/geometry-drafts/{draftId}/preview` | GeometryWorkflow |  |
| GET | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/versions/{routeVersionId}/geometry` | GeometryWorkflow |  |
| GET | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/versions/{routeVersionId}/segment-sets` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/versions/{routeVersionId}/segment-sets` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/versions/{routeVersionId}/segment-sets/preview` | GeometryWorkflow |  |
| GET | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/versions/{routeVersionId}/segment-sets/{segmentSetId}/pavement-layouts` | PavementWorkflow |  |
| GET | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/versions/{routeVersionId}/segment-sets/{setId}` | GeometryWorkflow |  |
| PUT | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/versions/{routeVersionId}/segment-sets/{setId}` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/versions/{routeVersionId}/segment-sets/{setId}/publish` | GeometryWorkflow |  |
| GET | `/api/v1/projects/{projectId}/route-systems` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/route-systems` | GeometryWorkflow |  |
| POST | `/api/v1/projects/{projectId}/route-versions/{routeVersionId}/segment-sets/{segmentSetId}/pavement-plans` | PavementWorkflow |  |

## Phản ánh và điều phối

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| GET | `/api/v1/cases` | Cases |  |
| GET | `/api/v1/cases/{caseId}` | Cases |  |
| POST | `/api/v1/cases/{caseId}/conclusions` | Cases | W11 |
| POST | `/api/v1/cases/{caseId}/publications` | Cases |  |
| POST | `/api/v1/cases/{caseId}/report-links` | Cases |  |
| POST | `/api/v1/cases/{caseId}/report-splits` | Cases |  |
| GET | `/api/v1/cases/{caseId}/reports` | CaseReportDetails |  |
| GET | `/api/v1/cases/{caseId}/reports/{reportId}/evidence/{evidenceId}/content` | CaseReportDetails |  |
| GET | `/api/v1/cases/{caseId}/routing-candidates` | CaseRouting |  |
| GET | `/api/v1/cases/{caseId}/routing-decisions` | CaseRouting |  |
| POST | `/api/v1/cases/{caseId}/routing-decisions` | CaseRouting |  |
| POST | `/api/v1/cases/{caseId}/triage` | Cases |  |
| GET | `/api/v1/company/road-map` | CaseRouting |  |
| POST | `/api/v1/projects/{projectId}/defects/{defectId}/publications` | PublicPublications |  |
| POST | `/api/v1/projects/{projectId}/publications/{publicId}/withdraw` | PublicPublications |  |
| GET | `/api/v1/projects/{projectId}/reports/{reportId}/matching-location` | ReportMatchingLocation |  |
| POST | `/api/v1/projects/{projectId}/reports/{reportId}/matching-location` | ReportMatchingLocation |  |
| GET | `/api/v1/projects/{projectId}/reports/{reportId}/possible-matches` | ReportPossibleMatches |  |
| GET | `/api/v1/public/publications/{publicId}` | PublicPublications |  |
| GET | `/api/v1/reports` | Reports |  |
| POST | `/api/v1/reports` | Reports | M11 |
| GET | `/api/v1/reports/{reportId}` | Reports | M12 |
| GET | `/api/v1/reports/{reportId}/evidence/{evidenceId}/download` | Reports |  |
| POST | `/api/v1/reports/{reportId}/supplements` | Reports | M14 |

## Lỗi và phân loại

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| GET | `/api/v1/catalog/defect-types` | DefectTypes | W01 |
| GET | `/api/v1/catalog/defect-types/admin` | DefectTypeAdministration |  |
| POST | `/api/v1/catalog/defect-types/admin` | DefectTypeAdministration |  |
| PUT | `/api/v1/catalog/defect-types/admin/{code}` | DefectTypeAdministration |  |
| GET | `/api/v1/projects/{projectId}/defect-statistics` | DefectStatistics |  |
| POST | `/api/v1/projects/{projectId}/defect-statistics` | DefectStatistics |  |
| GET | `/api/v1/projects/{projectId}/defects` | Defects |  |
| GET | `/api/v1/projects/{projectId}/defects/{defectId}` | Defects |  |
| POST | `/api/v1/projects/{projectId}/defects/{defectId}/assessments` | Defects |  |
| POST | `/api/v1/projects/{projectId}/defects/{defectId}/verification-decisions` | Defects |  |

## Điều phối và hiện trường

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| GET | `/api/v1/me/inspection-tasks` | InspectionTasks |  |
| GET | `/api/v1/projects/overviews` | WebCoordination |  |
| GET | `/api/v1/projects/{projectId}/ai-mock-runs` | DiscoveryCollections |  |
| GET | `/api/v1/projects/{projectId}/exports` | DiscoveryCollections |  |
| GET | `/api/v1/projects/{projectId}/field-inspection-tasks` | FieldInspectionWorkflow |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks` | FieldInspectionWorkflow |  |
| GET | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}` | FieldInspectionWorkflow |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/accept` | FieldInspectionWorkflow |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/assign` | FieldInspectionWorkflow |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/cancel` | FieldInspectionWorkflow |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/evidence-reuse` | FieldInspectionWorkflow |  |
| GET | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/evidence/{fileId}` | FieldInspectionWorkflow |  |
| GET | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/evidence/{fileId}/content` | FieldInspectionWorkflow |  |
| GET | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/geometry` | FieldInspectionWorkflow |  |
| GET | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/history` | FieldInspectionWorkflow |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/location-impact-decisions` | FieldInspectionWorkflow |  |
| GET | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/observation-grants` | FieldDiscovery |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/observation-grants` | FieldDiscovery |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/observation-grants/{grantId}/revoke` | FieldDiscovery |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/observations` | FieldDiscovery |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/reassign` | FieldInspectionWorkflow |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/reject` | FieldInspectionWorkflow |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/reviews` | FieldInspectionWorkflow |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/start` | FieldInspectionWorkflow |  |
| GET | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/start-origin` | FieldInspectionWorkflow |  |
| POST | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/submissions` | FieldInspectionWorkflow |  |
| GET | `/api/v1/projects/{projectId}/field-inspection-tasks/{taskId}/submissions/{submissionId}` | FieldInspectionWorkflow |  |
| GET | `/api/v1/projects/{projectId}/field-observations` | FieldDiscovery |  |
| GET | `/api/v1/projects/{projectId}/field-observations/{observationId}` | FieldDiscovery |  |
| POST | `/api/v1/projects/{projectId}/field-observations/{observationId}/decisions` | FieldDiscovery |  |
| POST | `/api/v1/projects/{projectId}/field-observations/{observationId}/submissions` | FieldDiscovery |  |
| PUT | `/api/v1/projects/{projectId}/locality` | WebCoordination |  |
| GET | `/api/v1/projects/{projectId}/member-contacts` | WebCoordination |  |
| GET | `/api/v1/projects/{projectId}/offline/devices` | DiscoveryCollections |  |
| GET | `/api/v1/projects/{projectId}/offline/grants` | DiscoveryCollections |  |
| GET | `/api/v1/projects/{projectId}/offline/packages` | DiscoveryCollections |  |
| GET | `/api/v1/projects/{projectId}/processing-jobs` | DiscoveryCollections |  |
| GET | `/api/v1/projects/{projectId}/repair-packages` | DiscoveryCollections |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items` | DiscoveryCollections |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/planning` | WebCoordination |  |
| PUT | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/planning` | WebCoordination |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/source-defect` | WebCoordination |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/planning` | WebCoordination |  |
| PUT | `/api/v1/projects/{projectId}/repair-packages/{packageId}/planning` | WebCoordination |  |
| GET | `/api/v1/projects/{projectId}/repair-policies` | WebCoordination |  |
| GET | `/api/v1/projects/{projectId}/retention/evaluations` | DiscoveryCollections |  |
| GET | `/api/v1/projects/{projectId}/survey-plans` | DiscoveryCollections |  |
| GET | `/api/v1/projects/{projectId}/survey-tasks` | DiscoveryCollections |  |
| GET | `/api/v1/projects/{projectId}/task-assignees` | WebCoordination |  |
| GET | `/api/v1/users/{userId}/organization` | WebCoordination |  |
| PUT | `/api/v1/users/{userId}/organization` | WebCoordination |  |

## Thiết bị và chuyến bay

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| GET | `/api/v1/datasets/{datasetId}/coverage` | SurveyV |  |
| GET | `/api/v1/datasets/{id}` | SurveyV |  |
| POST | `/api/v1/datasets/{id}/assessments` | SurveyAssessments |  |
| GET | `/api/v1/datasets/{id}/assessments/{assessmentId}` | SurveyAssessments |  |
| GET | `/api/v1/drones` | Drones |  |
| POST | `/api/v1/drones` | Drones |  |
| GET | `/api/v1/drones/{droneId}` | Drones |  |
| PATCH | `/api/v1/drones/{droneId}` | Drones |  |
| GET | `/api/v1/me/survey-tasks` | SurveyV |  |
| GET | `/api/v1/projects/{projectId}/baseline-selections` | SurveyAssessments |  |
| POST | `/api/v1/projects/{projectId}/baseline-selections` | SurveyAssessments |  |
| GET | `/api/v1/projects/{projectId}/baseline-selections/{id}` | SurveyAssessments |  |
| POST | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/survey-plans` | SurveyPlanning |  |
| POST | `/api/v1/projects/{projectId}/road-sections/{roadSectionId}/survey-requests` | SurveyPlanning |  |
| POST | `/api/v1/projects/{projectId}/survey-plans` | SurveyV |  |
| POST | `/api/v1/projects/{projectId}/survey-plans/{surveyPlanId}/postpone` | SurveyPlanning |  |
| POST | `/api/v1/projects/{projectId}/survey-tasks` | SurveyV |  |
| GET | `/api/v1/survey-plans/{id}` | SurveyV |  |
| POST | `/api/v1/survey-plans/{planId}/complete` | SurveyV |  |
| POST | `/api/v1/survey-plans/{planId}/occurrences/{occurrenceId}/postpone` | SurveyV |  |
| POST | `/api/v1/survey-plans/{planId}/postpone` | SurveyV |  |
| GET | `/api/v1/survey-tasks/{id}/work-package` | SurveyV |  |
| GET | `/api/v1/survey-tasks/{taskId}` | SurveyV |  |
| POST | `/api/v1/survey-tasks/{taskId}/accept` | SurveyV |  |
| POST | `/api/v1/survey-tasks/{taskId}/cancel` | SurveyV |  |
| POST | `/api/v1/survey-tasks/{taskId}/complete` | SurveyV |  |
| GET | `/api/v1/survey-tasks/{taskId}/datasets` | SurveyV |  |
| POST | `/api/v1/survey-tasks/{taskId}/datasets` | SurveyV |  |
| POST | `/api/v1/survey-tasks/{taskId}/decline` | SurveyV |  |
| GET | `/api/v1/survey-tasks/{taskId}/eligible-drones` | SurveyV |  |
| POST | `/api/v1/survey-tasks/{taskId}/reassign` | SurveyV |  |
| POST | `/api/v1/survey-tasks/{taskId}/supplements` | SurveyV |  |

## Phân tích AI

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| POST | `/api/v1/internal/processing-jobs/{jobId}/results` | ProcessingV |  |
| POST | `/api/v1/labels/{labelId}/review` | TrainingLabels |  |
| POST | `/api/v1/processing-jobs` | ProcessingV |  |
| GET | `/api/v1/processing-jobs/{jobId}` | ProcessingV |  |
| POST | `/api/v1/processing-jobs/{jobId}/retry` | ProcessingV |  |
| GET | `/api/v1/projects/{projectId}/ai-candidates/{detectionId}` | AiMockRuns |  |
| GET | `/api/v1/projects/{projectId}/ai-jobs/{jobId}/detections` | AiVideoTelemetry |  |
| POST | `/api/v1/projects/{projectId}/ai-mock-runs` | AiMockRuns |  |
| GET | `/api/v1/projects/{projectId}/ai-mock-runs/{runId}` | AiMockRuns |  |
| GET | `/api/v1/projects/{projectId}/ai-mock-runs/{runId}/result` | AiMockRuns |  |
| GET | `/api/v1/projects/{projectId}/ai-videos` | AiVideoTelemetry |  |
| GET | `/api/v1/projects/{projectId}/ai-videos/{workId}/telemetry` | AiVideoTelemetry |  |
| POST | `/api/v1/projects/{projectId}/ai-videos/{workId}/telemetry-revisions` | AiVideoTelemetry |  |
| GET | `/api/v1/projects/{projectId}/candidate-decisions` | Candidates |  |
| POST | `/api/v1/projects/{projectId}/candidate-decisions` | Candidates |  |
| GET | `/api/v1/projects/{projectId}/candidate-decisions/{decisionId}` | Candidates |  |
| GET | `/api/v1/projects/{projectId}/candidates` | Candidates |  |
| GET | `/api/v1/projects/{projectId}/defects/{defectId}/sources` | Candidates |  |
| GET | `/api/v1/projects/{projectId}/labels` | TrainingLabels |  |
| POST | `/api/v1/projects/{projectId}/labels` | TrainingLabels |  |
| GET | `/api/v1/projects/{projectId}/labels/{labelId}` | TrainingLabels |  |
| POST | `/api/v1/projects/{projectId}/labels/{labelId}/revisions` | TrainingLabels |  |
| POST | `/api/v1/projects/{projectId}/validation-runs` | ProcessingV |  |
| GET | `/api/v1/validation-runs/{runId}` | ProcessingV |  |

## Chính sách và sửa chữa

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| POST | `/api/v1/projects/{projectId}/repair-packages` | RepairPackages |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/eligibility` | RepairPackages |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items` | RepairPackages |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}` | Repairs |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/approve` | RepairPackages |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/assign` | RepairPackages |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/cancellations` | RepairLifecycle |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/corrections` | Repairs |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/eligibility` | RepairEligibility |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/final-confirmation` | RepairPackages |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/history` | Repairs |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/normal-successors` | RepairLifecycle |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/review-requests` | Repairs |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures` | RepairSafety |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures` | RepairSafety |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures/{measureId}` | RepairSafety |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures/{measureId}/checks` | RepairSafety |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures/{measureId}/installation` | RepairSafety |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures/{measureId}/resolution` | RepairSafety |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/safety-measures/{measureId}/warnings/{warningId}/acknowledgement` | RepairSafety |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/source-evidence/{evidenceId}/content` | RepairSourceEvidence |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/source-tasks/{taskId}/evidence/{fileId}` | RepairSourceReads |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/source-tasks/{taskId}/evidence/{fileId}/content` | RepairSourceReads |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/source-tasks/{taskId}/geometry` | RepairSourceReads |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/source-tasks/{taskId}/history` | RepairSourceReads |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/source-tasks/{taskId}/submissions/{submissionId}` | RepairSourceReads |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/assessment` | RepairExecution |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/attempts` | RepairExecution |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/attempts/reviews` | RepairExecution |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/attempts/supplements` | RepairExecution |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/execution-finish` | RepairExecution |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/execution-start` | RepairExecution |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/late-claims` | RepairLateClaims |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/late-claims` | RepairLateClaims |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/late-claims/{claimId}` | RepairLateClaims |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/late-claims/{claimId}/decisions` | RepairLateClaims |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/tasks/{taskId}/late-claims/{claimId}/submissions` | RepairLateClaims |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/temporary-safety-obligations` | RepairPackages |  |
| POST | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/temporary-safety-obligations` | RepairPackages |  |
| POST | `/api/v1/projects/{projectId}/repair-policies/drafts` | RepairPolicies |  |
| GET | `/api/v1/projects/{projectId}/repair-policies/drafts/{draftId}` | RepairPolicies |  |
| PUT | `/api/v1/projects/{projectId}/repair-policies/drafts/{draftId}` | RepairPolicies |  |
| POST | `/api/v1/projects/{projectId}/repair-policies/drafts/{draftId}/publish` | RepairPolicies |  |
| GET | `/api/v1/projects/{projectId}/repair-policies/revisions/{revisionId}` | RepairPolicies |  |
| POST | `/api/v1/projects/{projectId}/repair-policies/revisions/{revisionId}/revoke` | RepairPolicies |  |

## Đồng bộ thiết bị

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| POST | `/api/v1/projects/{projectId}/offline/artifacts` | OfflineWorkflow |  |
| GET | `/api/v1/projects/{projectId}/offline/artifacts/{artifactId}` | OfflineWorkflow |  |
| GET | `/api/v1/projects/{projectId}/offline/batches/{batchId}` | OfflineWorkflow |  |
| POST | `/api/v1/projects/{projectId}/offline/devices` | OfflineWorkflow |  |
| GET | `/api/v1/projects/{projectId}/offline/devices/{registrationId}` | OfflineWorkflow |  |
| POST | `/api/v1/projects/{projectId}/offline/devices/{registrationId}/revoke` | OfflineWorkflow |  |
| POST | `/api/v1/projects/{projectId}/offline/grants` | OfflineWorkflow |  |
| GET | `/api/v1/projects/{projectId}/offline/grants/{grantId}` | OfflineWorkflow |  |
| POST | `/api/v1/projects/{projectId}/offline/grants/{grantId}/revoke` | OfflineWorkflow |  |
| POST | `/api/v1/projects/{projectId}/offline/import` | OfflineWorkflow |  |
| GET | `/api/v1/projects/{projectId}/offline/origins/{originId}` | OfflineWorkflow |  |
| POST | `/api/v1/projects/{projectId}/offline/packages/export` | OfflineWorkflow |  |
| POST | `/api/v1/projects/{projectId}/offline/packages/prepare` | OfflineWorkflow |  |
| GET | `/api/v1/projects/{projectId}/offline/packages/{packageId}` | OfflineWorkflow |  |
| POST | `/api/v1/projects/{projectId}/offline/snapshots` | OfflineWorkflow |  |
| GET | `/api/v1/projects/{projectId}/offline/snapshots/{snapshotId}` | OfflineWorkflow |  |
| POST | `/api/v1/projects/{projectId}/offline/starts/reconcile` | OfflineWorkflow |  |
| POST | `/api/v1/projects/{projectId}/offline/sync` | OfflineWorkflow |  |
| POST | `/api/v1/projects/{projectId}/offline/time-anchors` | OfflineWorkflow |  |
| GET | `/api/v1/projects/{projectId}/offline/time-anchors/{anchorId}` | OfflineWorkflow |  |

## Tệp và bằng chứng

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| GET | `/api/v1/files/{fileId}` | Uploads | M29 |
| GET | `/api/v1/files/{fileId}/content` | Uploads |  |
| GET | `/api/v1/files/{fileId}/preview` | Uploads |  |
| GET | `/api/v1/files/{fileId}/preview/content` | Uploads |  |
| POST | `/api/v1/files/{fileId}/preview/retry` | Uploads |  |
| GET | `/api/v1/files/{fileId}/thumbnail/content` | Uploads |  |
| POST | `/api/v1/offline/uploads` | Uploads | M30 |
| POST | `/api/v1/projects/handover-upload-intents` | Uploads |  |
| POST | `/api/v1/projects/{projectId}/retention/evaluations` | Retention |  |
| GET | `/api/v1/projects/{projectId}/retention/evaluations/{id}` | Retention |  |
| GET | `/api/v1/projects/{projectId}/retention/files/{fileId}` | Retention |  |
| PUT | `/api/v1/projects/{projectId}/retention/files/{fileId}/basis` | Retention |  |
| GET | `/api/v1/reporter-evidence/files/{fileId}` | ReporterEvidence | M24 |
| GET | `/api/v1/reporter-evidence/files/{fileId}/content` | ReporterEvidence |  |
| GET | `/api/v1/reporter-evidence/publications/{publicationId}/reports/{reportId}/evidence/{evidenceId}/content` | ReporterEvidence |  |
| POST | `/api/v1/reporter-evidence/uploads` | ReporterEvidence | M20 |
| GET | `/api/v1/reporter-evidence/uploads/{uploadId}` | ReporterEvidence | M23 |
| POST | `/api/v1/reporter-evidence/uploads/{uploadId}/cancel` | ReporterEvidence |  |
| POST | `/api/v1/reporter-evidence/uploads/{uploadId}/complete` | ReporterEvidence | M22 |
| POST | `/api/v1/reporter-evidence/uploads/{uploadId}/part-urls` | ReporterEvidence | M21 |
| POST | `/api/v1/retention/holds` | Retention |  |
| GET | `/api/v1/retention/holds/{id}` | Retention |  |
| POST | `/api/v1/retention/holds/{id}/release` | Retention |  |
| POST | `/api/v1/uploads` | Uploads | M25 |
| GET | `/api/v1/uploads/{uploadId}` | Uploads | M28 |
| POST | `/api/v1/uploads/{uploadId}/cancel` | Uploads |  |
| POST | `/api/v1/uploads/{uploadId}/complete` | Uploads | M27 |
| POST | `/api/v1/uploads/{uploadId}/part-urls` | Uploads | M26 |

## Thông báo và thời hạn

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| GET | `/api/v1/notifications` | Notifications |  |
| POST | `/api/v1/notifications/read-batch` | H6NotificationOperations |  |
| GET | `/api/v1/notifications/{notificationId}` | Notifications |  |
| POST | `/api/v1/notifications/{notificationId}/read` | Notifications |  |
| GET | `/api/v1/notifications/{notificationId}/scope` | H6NotificationOperations |  |
| GET | `/api/v1/projects/{projectId}/clocks` | H6NotificationOperations |  |
| POST | `/api/v1/projects/{projectId}/clocks/{clockId}/appointments` | ClockDuty |  |
| POST | `/api/v1/projects/{projectId}/clocks/{clockId}/extensions` | ClockDuty |  |
| GET | `/api/v1/projects/{projectId}/receiving-requests` | BusinessDuty |  |
| GET | `/api/v1/projects/{projectId}/receiving-requests/{requestId}` | BusinessDuty |  |
| POST | `/api/v1/projects/{projectId}/receiving-requests/{requestId}/ack` | BusinessDuty |  |
| POST | `/api/v1/projects/{projectId}/receiving-requests/{requestId}/appointment` | BusinessDuty |  |
| DELETE | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/notification-supervisor` | NotificationSupervisor |  |
| GET | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/notification-supervisor` | NotificationSupervisor |  |
| PUT | `/api/v1/projects/{projectId}/repair-packages/{packageId}/items/{itemId}/notification-supervisor` | NotificationSupervisor |  |
| GET | `/api/v1/projects/{projectId}/weekly-digests/{digestId}` | H6NotificationOperations |  |

## Báo cáo và xuất dữ liệu

| Phương thức | Đường dẫn | Controller | RC4 |
|---|---|---|---|
| POST | `/api/v1/projects/{projectId}/exports` | Exports |  |
| GET | `/api/v1/projects/{projectId}/exports/{exportId}` | Exports |  |
| GET | `/api/v1/projects/{projectId}/exports/{exportId}/content` | Exports |  |
| GET | `/api/v1/projects/{projectId}/exports/{exportId}/manifest` | Exports |  |
| GET | `/api/v1/projects/{projectId}/reports/items` | Reporting |  |
| GET | `/api/v1/projects/{projectId}/reports/summary` | Reporting |  |
| GET | `/api/v1/projects/{projectId}/reports/timeline` | Reporting |  |
