/**
 * Database Schema - Explicit Named Re-exports
 */

// Pixel Tracking (Events, Creator Configs)
export {
  type AcquisitionFirstTouch,
  type AcquisitionJourney,
  type AcquisitionJourneyStage,
  acquisitionJourneyStages,
  acquisitionJourneys,
  type NewAcquisitionJourney,
} from './acquisition';
// Admin
export {
  type AdminAuditLog,
  type AdminCost,
  type AdminSystemSettings,
  adminAuditLog,
  adminCosts,
  adminSystemSettings,
  type CampaignSettings,
  campaignSettings,
  type NewAdminAuditLog,
  type NewAdminCost,
  type NewAdminSystemSettings,
  type NewCampaignSettings,
} from './admin';
// Agent Registry (Skills Catalog, Tools Catalog, Retouch Jobs)
export { agentVisibilityDrafts } from './agent-drafts';
export {
  type NewRetouchJob,
  type NewSkillRunEventRow,
  type NewSkillsCatalogRow,
  type NewSkillsCatalogVersionRow,
  type NewToolsCatalogRow,
  type RetouchJob,
  retouchJobs,
  type SkillRolloutAssignmentRow,
  type SkillRunEventRow,
  type SkillsCatalogRow,
  type SkillsCatalogVersionRow,
  skillRolloutAssignments,
  skillRunEvents,
  skillsCatalog,
  skillsCatalogVersions,
  type ToolsCatalogRow,
  toolsCatalog,
} from './agents';
export { aiCrawlerAnalyticsSnapshots } from './ai-crawler-analytics';
// Analytics (Clicks, Audience, Tips, Blocks)
export {
  type AudienceAction,
  type AudienceBlock,
  type AudienceMember,
  type AudienceSourceGroup,
  type AudienceSourceLink,
  audienceActions,
  audienceBlocks,
  audienceMembers,
  audienceProjectionSnapshots,
  audienceReferrers,
  audienceSourceGroups,
  audienceSourceLinks,
  type ClickEvent,
  clickEvents,
  type DailyProfileView,
  dailyProfileViews,
  FAN_NOTIFICATION_CONTENT_TYPES,
  type FanNotificationContentType,
  type FanNotificationPreferences,
  type NewAudienceAction,
  type NewAudienceBlock,
  type NewAudienceMember,
  type NewAudienceSourceGroup,
  type NewAudienceSourceLink,
  type NewClickEvent,
  type NewDailyProfileView,
  type NewNotificationSubscription,
  type NewServerAnalyticsEvent,
  type NewTip,
  type NotificationSubscription,
  notificationSubscriptions,
  publicProfileCaptureDismissals,
  type ServerAnalyticsEvent,
  serverAnalyticsEvents,
  type Tip,
  tips,
} from './analytics';
// Artist daily public-metric snapshots (append-only)
export {
  ARTIST_DAILY_SNAPSHOT_SOURCES,
  type ArtistDailySnapshot,
  type ArtistDailySnapshotProvenance,
  type ArtistDailySnapshotSource,
  artistDailySnapshots,
  type NewArtistDailySnapshot,
} from './artist-daily-snapshots';
// Audit (Ingest Audit Logs)
export {
  type IngestAuditLog,
  ingestAuditLogs,
  type NewIngestAuditLog,
} from './audit';
// Auth & Users
export {
  type NewUser,
  type NewUserSettings,
  type User,
  type UserSettings,
  userSettings,
  users,
} from './auth';
// Better Auth (self-hosted auth core tables)
export {
  type BaAccount,
  type BaSession,
  type BaUser,
  type BaVerification,
  baAccounts,
  baJwks,
  baOauthAccessTokens,
  baOauthClientAssertions,
  baOauthClientResources,
  baOauthClients,
  baOauthConsents,
  baOauthRefreshTokens,
  baOauthResources,
  baPasskeys,
  baSessions,
  baUsers,
  baVerifications,
  type NewBaAccount,
  type NewBaSession,
  type NewBaUser,
  type NewBaVerification,
} from './better-auth';
// Billing (Stripe, Audit)
export {
  type BillingAuditLog,
  billingAuditLog,
  type NewBillingAuditLog,
  type NewStripeWebhookEvent,
  priceLocks,
  type StripeWebhookEvent,
  stripeWebhookEvents,
} from './billing';
// Chat (Conversations, Messages, Audit)
export {
  type ChatAuditLog,
  type ChatConversation,
  type ChatMessage,
  type ChatTurn,
  chatAuditLog,
  chatConversations,
  chatMessages,
  chatTurns,
  type NewChatAuditLog,
  type NewChatConversation,
  type NewChatMessage,
  type NewChatTurn,
} from './chat';
// Coding Agent Run Ingestion (JOV-6508)
export {
  type CodingAgentRun,
  codingAgentRuns,
  type NewCodingAgentRun,
} from './coding-agent-runs';
export { connectorWriteReceipts } from './connector-write-receipts';
// AI Connectors (v1)
export {
  type AgentRun,
  agentRuns,
  type ConnectorAccount,
  type ConnectorSyncState,
  type ContextFact,
  connectorAccounts,
  connectorSyncStates,
  contextFacts,
  type ExternalObject,
  externalObjects,
  type NewAgentRun,
  type NewConnectorAccount,
  type NewConnectorSyncState,
  type NewContextFact,
  type NewExternalObject,
  type NewSuggestedAction,
  type NewWebhookDelivery,
  type NewWorkflowRun,
  type NewWorkflowRunOutcome,
  type SuggestedAction,
  suggestedActions,
  type WebhookDelivery,
  type WorkflowRun,
  type WorkflowRunOutcome,
  webhookDeliveries,
  workflowRunOutcomes,
  workflowRuns,
} from './connectors';
// Canonical Contacts (customer lifecycle)
export {
  type Contact,
  type ContactStageTransition,
  contactEvidenceReviews,
  contactStageTransitions,
  contacts,
  type NewContact,
  type NewContactStageTransition,
} from './contacts';
// Content (Providers, Releases, Recordings, Tracks)
export {
  type Artist,
  type ArtistRole,
  type ArtistType,
  artists,
  type ContentSlugRedirect,
  contentSlugRedirects,
  type DiscogRecording,
  type DiscogRelease,
  type DiscogReleaseTrack,
  type DiscogTrack,
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
  discogTracks,
  type NewArtist,
  type NewContentSlugRedirect,
  type NewDiscogRecording,
  type NewDiscogRelease,
  type NewDiscogReleaseTrack,
  type NewDiscogTrack,
  type NewProvider,
  type NewProviderLink,
  type NewRecordingArtist,
  type NewReleaseArtist,
  type NewSmartLinkTarget,
  type NewTrackArtist,
  type Provider,
  type ProviderLink,
  providerLinks,
  providers,
  type RecordingArtist,
  type ReleaseArtist,
  recordingArtists,
  releaseArtists,
  type SmartLinkTarget,
  smartLinkTargets,
  type TrackArtist,
  trackArtists,
} from './content';
// Versioned content records (content as data)
export {
  type ContentRecordEventRow,
  type ContentRecordLiveRow,
  type ContentRecordVersionRow,
  contentRecordEvents,
  contentRecordLive,
  contentRecordVersions,
} from './content-records';
// Conversation Insights (JOV-6784)
export {
  type ConversationObjection,
  type ConversationSignal,
  conversationObjections,
  conversationSignals,
  type NewConversationObjection,
  type NewConversationSignal,
} from './conversation-insights';
export { creatorCompCardSource, creatorCompCards } from './creator-comp-cards';
// Private creator documents and exact-revision capture handoffs (JOV-5173)
export {
  type CreatorDocument,
  type CreatorDocumentContent,
  type CreatorDocumentRevision,
  creatorCaptureHandoffs,
  creatorClaimEvidenceStateEnum,
  creatorClaimKindEnum,
  creatorDocumentKindEnum,
  creatorDocumentRevisions,
  creatorDocumentStageEnum,
  creatorDocuments,
  creatorRevisionApprovals,
  creatorRevisionClaims,
} from './creator-documents';
export { creatorPersonFacts } from './creator-person-facts';
// Dashboard views (agent-published shareable views)
export {
  type DashboardViewRow,
  type DashboardViewVersionRow,
  dashboardViews,
  dashboardViewVersions,
  type NewDashboardViewRow,
} from './dashboard-views';
export {
  dogfooderBindings,
  dogfooders,
} from './dogfooders';
// DSP Bio Sync (Bio update pushes to DSPs)
export {
  type DspBioSyncMetadata,
  type DspBioSyncRequest,
  dspBioSyncRequests,
  type NewDspBioSyncRequest,
} from './dsp-bio-sync';
// DSP Catalog Scan (Discography mismatch detection)
export {
  type DspCatalogMismatch,
  type DspCatalogScan,
  dspCatalogMismatches,
  dspCatalogScans,
  type NewDspCatalogMismatch,
  type NewDspCatalogScan,
} from './dsp-catalog-scan';
// DSP Enrichment (Cross-platform matches, enrichment data)
export {
  type DspArtistMatch,
  type DspExternalUrls,
  type DspImageUrls,
  type DspMatchConfidenceBreakdown,
  dspArtistMatches,
  type FanReleaseNotification,
  fanReleaseNotifications,
  type NewDspArtistMatch,
  type NewFanReleaseNotification,
  type NewSocialLinkSuggestion,
  type SocialLinkSuggestion,
  type SocialSuggestionConfidenceBreakdown,
  socialLinkSuggestions,
} from './dsp-enrichment';
// Email Engagement (Opens, Clicks, Drip Campaigns)
export {
  type CampaignEnrollment,
  type CampaignSequence,
  type CampaignStep,
  type CampaignStepCondition,
  campaignEnrollments,
  campaignSequences,
  type EmailEngagement,
  type EmailEngagementEventType,
  type EmailEngagementMetadata,
  emailEngagement,
  type NewCampaignEnrollment,
  type NewCampaignSequence,
  type NewEmailEngagement,
  type TrackedEmailType,
} from './email-engagement';
export {
  agentRunStatusEnum,
  artistRoleEnum,
  artistTypeEnum,
  audienceDeviceTypeEnum,
  audienceIntentLevelEnum,
  audienceMemberTypeEnum,
  catalogMismatchStatusEnum,
  catalogMismatchTypeEnum,
  catalogScanStatusEnum,
  chatMessageRoleEnum,
  claimInviteStatusEnum,
  codingAgentCostSourceEnum,
  codingAgentOutcomeEnum,
  codingAgentSourceEnum,
  connectorProviderEnum,
  connectorStatusEnum,
  contactChannelEnum,
  contactLifecycleStageEnum,
  contactRoleEnum,
  contentSlugTypeEnum,
  contextFactKindEnum,
  conversationFunnelStageEnum,
  creatorDistributionEventTypeEnum,
  creatorDistributionPlatformEnum,
  creatorRoleEnum,
  creatorTypeEnum,
  currencyCodeEnum,
  deliveryStatusEnum,
  discogReleaseTypeEnum,
  dspBioSyncMethodEnum,
  dspBioSyncStatusEnum,
  dspMatchStatusEnum,
  inboxEmailCategoryEnum,
  inboxOutboundSentByEnum,
  inboxThreadPriorityEnum,
  inboxThreadStatusEnum,
  ingestionJobStatusEnum,
  ingestionSourceTypeEnum,
  ingestionStatusEnum,
  insightCategoryEnum,
  insightPriorityEnum,
  insightRunStatusEnum,
  insightStatusEnum,
  insightTypeEnum,
  leadAttributionStatusEnum,
  leadDiscoverySourceEnum,
  leadOutreachRouteEnum,
  leadOutreachStatusEnum,
  leadRampModeEnum,
  leadSourcePlatformEnum,
  leadStatusEnum,
  libraryAssetApprovalStatusEnum,
  libraryAssetVisibilityEnum,
  libraryProfileVisibilityEnum,
  linkTypeEnum,
  merchCardStatusEnum,
  merchDesignLaneEnum,
  merchDesignOptionStatusEnum,
  merchFulfillmentJobStatusEnum,
  merchGenerationStatusEnum,
  merchOrderStatusEnum,
  merchPayoutStatusEnum,
  merchQaDispositionEnum,
  merchQaSeverityEnum,
  merchQaVerdictEnum,
  merchTechniqueEnum,
  metadataSubmissionIssueStatusEnum,
  metadataSubmissionStatusEnum,
  notificationChannelEnum,
  objectionStatusEnum,
  outreachChannelEnum,
  outreachStatusEnum,
  personFactVisibilityEnum,
  photoStatusEnum,
  pixelEventTypeEnum,
  pixelForwardStatusEnum,
  playlistStatusEnum,
  profileApprovalEventEnum,
  profileApprovalStatusEnum,
  profileClaimRoleEnum,
  profileOwnershipActionEnum,
  profileRiskyActionEnum,
  providerKindEnum,
  providerLinkOwnerEnum,
  referralCommissionStatusEnum,
  referralStatusEnum,
  releaseNotificationStatusEnum,
  releaseNotificationTypeEnum,
  releaseTaskAssigneeTypeEnum,
  releaseTaskPriorityEnum,
  releaseTaskStatusEnum,
  retouchJobStatusEnum,
  scraperStrategyEnum,
  senderStatusEnum,
  skillKindEnum,
  skillLifecycleEnum,
  socialAccountStatusEnum,
  socialLinkStateEnum,
  socialSuggestionStatusEnum,
  subscriptionPlanEnum,
  subscriptionStatusEnum,
  suggestedActionStatusEnum,
  suppressionReasonEnum,
  taskAgentStatusEnum,
  taskAssigneeKindEnum,
  themeModeEnum,
  tipStatusEnum,
  userStatusLifecycleEnum,
  waitlistInviteStatusEnum,
  waitlistStatusEnum,
  webhookProviderEnum,
  workflowRunStatusEnum,
} from './enums';
// Feature flag per-environment overrides
export {
  type FeatureFlagAuditEventRow,
  type FeatureFlagOverrideRow,
  featureFlagAuditEvents,
  featureFlagOverrides,
} from './feature-flags';
// Feedback
export {
  type FeedbackClassification,
  type FeedbackDecisionKind,
  type FeedbackDecisionRow,
  type FeedbackDisposition,
  type FeedbackItem,
  type FeedbackVote,
  feedbackClassificationEnumValues,
  feedbackDecisionEnumValues,
  feedbackDecisions,
  feedbackDispositionEnumValues,
  feedbackItems,
  feedbackStatusEnumValues,
  feedbackVoteEnumValues,
  type NewFeedbackDecisionRow,
  type NewFeedbackItem,
} from './feedback';
// Finance (Owner-only personal financial data — JOV-4609, JOV-4612)
export {
  type FinanceAccount,
  type FinanceAnomaly,
  type FinanceBalanceSnapshot,
  type FinanceBudgetSettings,
  type FinanceBudgetTarget,
  type FinanceClassificationRule,
  type FinanceExport,
  type FinanceInstitution,
  type FinanceLedgerEvent,
  type FinanceSyncState,
  type FinanceTransaction,
  type FinanceTransactionClassification,
  type FinanceTransactionSplit,
  financeAccounts,
  financeAnomalies,
  financeBalanceSnapshots,
  financeBudgetSettings,
  financeBudgetTargets,
  financeClassificationRules,
  financeExports,
  financeInstitutions,
  financeLedgerEvents,
  financeSyncStates,
  financeTransactionClassifications,
  financeTransactionSplits,
  financeTransactions,
  type NewFinanceAccount,
  type NewFinanceAnomaly,
  type NewFinanceBalanceSnapshot,
  type NewFinanceBudgetSettings,
  type NewFinanceBudgetTarget,
  type NewFinanceClassificationRule,
  type NewFinanceExport,
  type NewFinanceInstitution,
  type NewFinanceLedgerEvent,
  type NewFinanceSyncState,
  type NewFinanceTransaction,
  type NewFinanceTransactionClassification,
  type NewFinanceTransactionSplit,
} from './finance';
// Identity (Cross-platform artist identity links)
export {
  type ArtistIdentityLink,
  artistIdentityLinks,
  type NewArtistIdentityLink,
} from './identity';
// Inbox (Inbound emails, Threads, Outbound routing replies)
export {
  type EmailThread,
  emailThreads,
  type InboundEmail,
  inboundEmails,
  type NewEmailThread,
  type NewInboundEmail,
  type NewOutboundReply,
  type OutboundReply,
  outboundReplies,
} from './inbox';
// Ingestion
export {
  type IngestionJob,
  ingestionJobs,
  type NewIngestionJob,
  type NewScraperConfig,
  type ScraperConfig,
  scraperConfigs,
} from './ingestion';
// AI Insights (AI-generated analytics insights)
export {
  aiInsights,
  insightGenerationRuns,
} from './insights';
// Investor Portal (investors.jov.ie)
export {
  type InvestorLink,
  type InvestorSettings,
  type InvestorStakeholderRecord,
  type InvestorUpdateCandidate,
  type InvestorUpdateCandidateDecision,
  type InvestorUpdateDeliveryEvent,
  type InvestorUpdateDraft,
  type InvestorUpdateFinalApproval,
  type InvestorView,
  investorLinks,
  investorPortalContent,
  investorSettings,
  investorStageEnum,
  investorStakeholderRecords,
  investorUpdateCandidateDecisions,
  investorUpdateCandidates,
  investorUpdateDeliveryEvents,
  investorUpdateDrafts,
  investorUpdateFinalApprovals,
  investorViews,
  type NewInvestorLink,
  type NewInvestorSettings,
  type NewInvestorView,
} from './investors';
// iOS APNs device registrations
export {
  IOS_PUSH_ENVIRONMENTS,
  type IosPushDevice,
  type IosPushEnvironment,
  iosPushDevices,
  type NewIosPushDevice,
} from './ios-push-devices';
// Leads (Discovery Pipeline)
export {
  type DiscoveryKeyword,
  discoveryKeywords,
  type Lead,
  type LeadFunnelEvent,
  type LeadGuardrailThresholds,
  type LeadPipelineSettings,
  type LeadSearchResult,
  type LeadSignalSnapshot,
  leadFunnelEvents,
  leadPipelineSettings,
  leadSearchResults,
  leads,
  type NewDiscoveryKeyword,
  type NewLead,
  type NewLeadFunnelEvent,
  type NewLeadPipelineSettings,
  type NewLeadSearchResult,
} from './leads';
// Library asset approval + independent profile visibility (JOV-2932, JOV-4662)
export {
  type LibraryAssetApprovalStatusRow,
  type LibraryAssetApprovalStatusValue,
  libraryAssetApprovalStatuses,
  type NewLibraryAssetApprovalStatusRow,
} from './library';
// Library Asset Share (per-asset public/private URLs)
export {
  type LibraryAssetShareSettingsRow,
  type LibraryAssetVisibilityValue,
  libraryAssetShareSettings,
  type NewLibraryAssetShareSettingsRow,
} from './library-asset-share';
// Library content graph (private relationship graph, artist rules, experiments)
export {
  type ArtistRule,
  type ArtistRuleEvent,
  type ArtistRuleException,
  artistRuleEvents,
  artistRuleEventTypeEnum,
  artistRuleExceptions,
  artistRuleScopeEnum,
  artistRuleStatusEnum,
  artistRuleStrengthEnum,
  artistRules,
  type CreatorBrand,
  type CreatorOffer,
  creatorBrands,
  creatorOffers,
  type LibraryJsonPayload,
  type LibraryRelationship,
  libraryEntityTypeEnum,
  libraryRelationshipKindEnum,
  libraryRelationshipStatusEnum,
  libraryRelationships,
  type NewArtistRule,
  type NewArtistRuleEvent,
  type NewArtistRuleException,
  type NewCreatorBrand,
  type NewCreatorOffer,
  type NewLibraryRelationship,
  type NewOptimizationExperiment,
  type OptimizationExperiment,
  optimizationExperimentStatusEnum,
  optimizationExperiments,
} from './library-content-graph';
// Library creator video placements (JOV-17734)
export * from './library-creator-placements';
// Post-release presence, collision repair, and rightsholder evidence
export {
  type LibraryPresenceFinding,
  type LibraryRightsholderEvidence,
  libraryCollisionDispositionEnum,
  libraryPresenceActionModeEnum,
  libraryPresenceFindingKindEnum,
  libraryPresenceFindingStatusEnum,
  libraryPresenceFindings,
  libraryPresenceIssueTypeEnum,
  libraryRightsholderEvidence,
  rightsholderDomainEnum,
  rightsholderEvidenceClassEnum,
  rightsholderEvidenceSourceEnum,
} from './library-presence';
// Library Share Drops (press kit / label review portals)
export {
  type LibraryShareDrop,
  type LibraryShareDropItem,
  type LibraryShareDropLayout,
  libraryShareDropItems,
  libraryShareDropLayoutEnum,
  libraryShareDrops,
  type NewLibraryShareDrop,
  type NewLibraryShareDropItem,
} from './library-share-drops';
// Links (Social, Wrapped, Signed)
export {
  type DashboardIdempotencyKey,
  dashboardIdempotencyKeys,
  type NewDashboardIdempotencyKey,
  type NewSignedLinkAccess,
  type NewSocialAccount,
  type NewSocialLink,
  type NewWrappedLink,
  type SignedLinkAccess,
  type SocialAccount,
  type SocialLink,
  signedLinkAccess,
  socialAccounts,
  socialLinks,
  type WrappedLink,
  wrappedLinks,
} from './links';
// Memory Core v0 (evidence-backed entity graph) — gh-9872 / JOV-2706
export {
  // inferred types (all 12 tables)
  type MemoryAsset,
  type MemoryAssetEntityMention,
  type MemoryEnrichmentJob,
  type MemoryEntity,
  type MemoryEntityAlias,
  type MemoryEntityEdge,
  type MemoryEntityIdentity,
  type MemoryEntityStatus,
  type MemoryEntityType,
  type MemoryEvent,
  type MemoryEventParticipant,
  type MemoryObservation,
  type MemoryObservationStatus,
  type MemoryOpportunity,
  type MemoryOpportunityStatus,
  type MemorySourceRecord,
  type MemorySourceType,
  // tables
  memoryAssetEntityMentions,
  memoryAssets,
  memoryEnrichmentJobs,
  memoryEntities,
  memoryEntityAliases,
  memoryEntityEdges,
  memoryEntityIdentities,
  // enums (pgEnum + values arrays + TS types per patterns in user-interviews/feedback/etc)
  memoryEntityStatusEnum,
  memoryEntityStatusEnumValues,
  memoryEntityTypeEnum,
  memoryEntityTypeEnumValues,
  memoryEventParticipants,
  memoryEvents,
  memoryObservationStatusEnum,
  memoryObservationStatusEnumValues,
  memoryObservations,
  memoryOpportunities,
  memoryOpportunityStatusEnum,
  memoryOpportunityStatusEnumValues,
  memorySourceRecords,
  memorySourceTypeEnum,
  memorySourceTypeEnumValues,
  type NewMemoryAsset,
  type NewMemoryAssetEntityMention,
  type NewMemoryEnrichmentJob,
  type NewMemoryEntity,
  type NewMemoryEntityAlias,
  type NewMemoryEntityEdge,
  type NewMemoryEntityIdentity,
  type NewMemoryEvent,
  type NewMemoryEventParticipant,
  type NewMemoryObservation,
  type NewMemoryOpportunity,
  type NewMemorySourceRecord,
} from './memory';
// Merch (Jovie-owned storefront products, orders, fulfillment, payout ledger)
export {
  type MerchArtistBrief,
  type MerchCandidateQaReview,
  type MerchCard,
  type MerchDesignOption,
  type MerchFulfillmentJob,
  type MerchGenerationBatch,
  type MerchLearningSnapshot,
  type MerchOrder,
  type MerchPayoutLedgerEntry,
  type MerchPricingSnapshot,
  type MerchPrintfulSnapshot,
  type MerchShippingAddress,
  type MerchVariantMap,
  type MerchVisibilityRules,
  merchCandidateQaReviews,
  merchCards,
  merchDesignOptions,
  merchFulfillmentJobs,
  merchGenerationBatches,
  merchOrders,
  merchPayoutLedgerEntries,
  type NewMerchCandidateQaReview,
  type NewMerchCard,
  type NewMerchDesignOption,
  type NewMerchFulfillmentJob,
  type NewMerchGenerationBatch,
  type NewMerchOrder,
  type NewMerchPayoutLedgerEntry,
} from './merch';
// Merch rights checks (JOV-16107)
export * from './merch-rights';
export {
  type MetadataSubmissionArtifact,
  type MetadataSubmissionIssue,
  type MetadataSubmissionRequest,
  type MetadataSubmissionSnapshot,
  type MetadataSubmissionSnapshotData,
  type MetadataSubmissionTarget,
  metadataSubmissionArtifacts,
  metadataSubmissionIssues,
  metadataSubmissionRequests,
  metadataSubmissionSnapshots,
  metadataSubmissionTargets,
  type NewMetadataSubmissionArtifact,
  type NewMetadataSubmissionIssue,
  type NewMetadataSubmissionRequest,
  type NewMetadataSubmissionSnapshot,
  type NewMetadataSubmissionTarget,
} from './metadata-submissions';
// Model experiments (per-workflow A/B bake-off + cost-aware promotion, GH #11462)
export {
  type ModelExperiment,
  type ModelExperimentCandidate,
  type ModelExperimentStatus,
  type ModelPromotion,
  type ModelUsageEvent,
  modelExperimentStatusEnumValues,
  modelExperiments,
  modelPromotions,
  modelUsageEvents,
  type NewModelExperiment,
  type NewModelPromotion,
  type NewModelUsageEvent,
} from './model-experiments';
export { musicResolverReceipts } from './music-resolver';
// Notifications (SMS subscribe intents, cross-artist contact identity)
export {
  type NewNotificationContact,
  type NewSmsSubscribeIntent,
  type NotificationContact,
  notificationContacts,
  type SmsContactStatus,
  type SmsIntentStatus,
  type SmsSubscribeIntent,
  smsSubscribeIntents,
} from './notifications';
// Onboarding deterministic script lines (JOV-3806)
export {
  type NewOnboardingScriptLine,
  type OnboardingScriptLine,
  onboardingScriptLines,
} from './onboarding-script';
// Ovie MCP operating records (initiatives / decisions)
export {
  type OvieOperatingKvRow,
  ovieOperatingKv,
} from './ovie';
export {
  type CreatorPixel,
  creatorPixels,
  type NewCreatorPixel,
  type NewPixelEvent,
  type PixelEvent,
  type PixelEventData,
  type PixelForwardingStatus,
  pixelEvents,
} from './pixels';
// Playlists (Jovie-curated playlists)
export { playlistDrafts } from './playlist-drafts';
export {
  type JoviePlaylist,
  type JoviePlaylistTrack,
  joviePlaylists,
  joviePlaylistTracks,
  type NewJoviePlaylist,
  type NewJoviePlaylistTrack,
} from './playlists';
// Pre-save campaigns (Spotify, Apple Music)
export {
  type NewPreSaveToken,
  type PreSaveToken,
  preSaveTokens,
} from './pre-save';
// Product Update Subscribers
export {
  type NewProductUpdateSubscriber,
  type ProductUpdateSubscriber,
  productUpdateSubscribers,
} from './product-update-subscribers';
// Profile team approvals (JOV-6601 least-privilege owner approval)
export {
  type NewProfileActionApproval,
  type NewProfileApprovalEvent,
  type ProfileActionApproval,
  type ProfileApprovalEvent,
  profileActionApprovals,
  profileApprovalEvents,
} from './profile-approvals';
export {
  type NewProfileInquiry,
  type ProfileInquiry,
  profileInquiries,
} from './profile-inquiries';
// Provider-neutral artist search monitoring and issue evidence
export {
  type ProfileSearchQuery,
  type ProfileSearchResult,
  type ProfileSearchRun,
  type ProfileSurfaceIssue,
  profileSearchProviderHealth,
  profileSearchQueries,
  profileSearchResults,
  profileSearchRuns,
  profileSurfaceIssues,
} from './profile-search';
// Unified public profile surface registry
export {
  type NewProfileSurface,
  type NewProfileSurfaceSource,
  type ProfileSurface,
  type ProfileSurfaceMonitoringPreference,
  type ProfileSurfaceQualificationEvent,
  type ProfileSurfaceSource,
  profileSurfaceMonitoringPreferences,
  profileSurfaceQualificationEvents,
  profileSurfaceSources,
  profileSurfaces,
} from './profile-surfaces';
export {
  type CreatorAvatarCandidate,
  type CreatorClaimInvite,
  type CreatorContact,
  type CreatorContactAssignment,
  type CreatorContactPerson,
  type CreatorContactResponsibility,
  type CreatorDistributionEvent,
  type CreatorDistributionEventMetadata,
  type CreatorProfile,
  type CreatorProfileAttribute,
  creatorAvatarCandidates,
  creatorClaimInvites,
  creatorContactAssignments,
  creatorContactPeople,
  creatorContactResponsibilities,
  creatorContacts,
  creatorDistributionEvents,
  creatorProfileAttributes,
  creatorProfiles,
  type FitScoreBreakdown,
  type NewCreatorAvatarCandidate,
  type NewCreatorClaimInvite,
  type NewCreatorContact,
  type NewCreatorContactAssignment,
  type NewCreatorContactPerson,
  type NewCreatorContactResponsibility,
  type NewCreatorDistributionEvent,
  type NewCreatorProfile,
  type NewCreatorProfileAttribute,
  type NewProfileOwnershipLog,
  type NewProfilePhoto,
  type NewUserProfileClaim,
  type NotificationPreferences,
  // Profile ownership audit log
  type ProfileOwnershipLog,
  type ProfilePhoto,
  profileOwnershipLog,
  profilePhotos,
  // User-profile claims (ownership)
  type UserProfileClaim,
  userProfileClaims,
} from './profiles';
// Promo Downloads
export {
  type NewPromoDownload,
  type NewPromoDownloadEvent,
  type PromoDownload,
  type PromoDownloadEvent,
  promoDownloadEvents,
  promoDownloads,
} from './promo-downloads';
// Recipient preferences (quiet hours, channels, marketing consent) — JOV-6141
export {
  BRIEFING_BEHAVIORS,
  DEFAULT_QUIET_HOURS_END,
  DEFAULT_QUIET_HOURS_START,
  MARKETING_CONSENT_VERSION,
  type NewRecipientPreference,
  RECIPIENT_CHANNELS,
  RECIPIENT_KINDS,
  RECIPIENT_PREFERENCES_VERSION,
  type RecipientPreference,
  recipientPreferences,
  TIM_DEFAULT_TIMEZONE,
  WEEKEND_BEHAVIORS,
} from './recipient-preferences';
// Referral Program (Codes, Referrals, Commissions, Commission Reversals)
export * from './referrals';
export {
  releaseDailyPostDismissals,
  releaseDailyPostEntries,
  releaseDailyPosts,
  releaseMergeEvents,
} from './release-communications';
export { releaseFaceApprovals } from './release-face-approvals';
// Release Tasks (Templates, Template Items, Tasks, Catalog, Clusters, Snapshots, Telemetry)
export {
  type CustomTaskTelemetry,
  customTaskTelemetry,
  type NewCustomTaskTelemetry,
  type NewReleaseSkillCluster,
  type NewReleaseTask,
  type NewReleaseTaskCatalog,
  type NewReleaseTaskSnapshot,
  type NewReleaseTaskTemplate,
  type NewReleaseTaskTemplateItem,
  type ReleaseSkillCluster,
  type ReleaseTask,
  type ReleaseTaskCatalog,
  type ReleaseTaskSnapshot,
  type ReleaseTaskTemplate,
  type ReleaseTaskTemplateItem,
  releaseSkillClusters,
  releaseTaskCatalog,
  releaseTaskSnapshots,
  releaseTasks,
  releaseTaskTemplateItems,
  releaseTaskTemplates,
} from './release-tasks';
// Revenue Cohorts (IRPAA cohort tags + pre-Jovie baselines) — gh-12141
export {
  ARTIST_REVENUE_COHORTS,
  type ArtistCohortMatchCriteria,
  type ArtistRevenueCohort,
  type ArtistRevenueCohortRow,
  artistRevenueCohorts,
  type NewArtistRevenueCohortRow,
} from './revenue-cohorts';
export {
  type CreatorProfileRider,
  creatorProfileRiders,
  type NewCreatorProfileRider,
  RIDER_VISIBILITIES,
  type RiderSection,
  type RiderVisibility,
} from './riders';
// Owner-isolated royalty evidence
export {
  royaltySources,
  royaltyStatementLines,
  royaltyStatementVersions,
} from './royalties';
// Sender (Email Quotas, Sending Reputation, Send Attribution)
export {
  type CreatorEmailQuota,
  type CreatorSendingReputation,
  creatorEmailQuotas,
  creatorSendingReputation,
  type EmailSendAttribution,
  emailSendAttribution,
  type NewCreatorEmailQuota,
  type NewCreatorSendingReputation,
  type NewEmailSendAttribution,
  type QuotaMetadata,
  type ReleaseEmailMonthlyUsage,
  type ReputationMetadata,
  releaseEmailMonthlyUsage,
} from './sender';
// Unclaimed public Jovie links (`/l/{code}`)
export {
  type NewSmartLink,
  type SmartLink,
  type SmartLinkProviderRow,
  smartLinks,
} from './smart-links';
// Suppression (Email Suppressions, Webhook Events, Delivery Logs)
export {
  type CategorySubscription,
  categorySubscriptions,
  type DeliveryLogMetadata,
  type EmailSuppression,
  emailSuppressions,
  type NewCategorySubscription,
  type NewEmailSuppression,
  type NewNotificationDeliveryLog,
  type NewUnsubscribeToken,
  type NewWebhookEvent,
  type NotificationDeliveryLog,
  notificationDeliveryLog,
  type SuppressionMetadata,
  type UnsubscribeToken,
  unsubscribeTokens,
  type WebhookEvent,
  webhookEvents,
} from './suppression';
// Tasks
export {
  type NewTask,
  type Task,
  tasks,
} from './tasks';
// Agent test-account leases and time-boxed fixture grants (B13)
export * from './test-account-grants';
export * from './test-account-leases';
// Tip Audience (Fan notifications from tips)
export {
  type NewTipAudienceMember,
  type TipAudienceMember,
  tipAudience,
  tipAudienceSourceEnum,
} from './tip-audience';
// Tour (Tour Dates)
export {
  type NewTourDate,
  type TourDate,
  ticketStatusEnum,
  tourDateProviderEnum,
  tourDates,
} from './tour';
// User Interviews (Mom Test interviews post-onboarding)
export {
  type InterviewMetadata,
  type InterviewSummaryStructured,
  type InterviewTranscriptEntry,
  type NewUserInterview,
  type UserInterview,
  type UserInterviewStatus,
  userInterviewStatusEnumValues,
  userInterviews,
} from './user-interviews';
// Waitlist
export * from './waitlist';
// Apple Wallet profile passes
export {
  type AppleWalletPassDevice,
  type AppleWalletPassRegistration,
  type AppleWalletProfilePass,
  appleWalletPassDevices,
  appleWalletPassRegistrations,
  appleWalletProfilePasses,
  type NewAppleWalletPassDevice,
  type NewAppleWalletPassRegistration,
  type NewAppleWalletProfilePass,
} from './wallet';
// Generic Identity ↔ Work facade over the music-specific content tables
// (JOV-7631; physical renames land with JOV-7323)
export {
  type NewWork,
  type NewWorkCredit,
  type NewWorkItem,
  type NewWorkItemCredit,
  type NewWorkItemPlacement,
  type Work,
  type WorkCredit,
  type WorkCreditRole,
  type WorkItem,
  type WorkItemCredit,
  type WorkItemPlacement,
  workCredits,
  workItemCredits,
  workItemPlacements,
  workItems,
  works,
} from './works';
// YouTube Video Library (channel video sync, metrics, thumbnail history, ISRC links — JOV-5136)
export {
  type NewYoutubeThumbnailVersion,
  type NewYoutubeVideo,
  type NewYoutubeVideoMetricSnapshot,
  type NewYoutubeVideoReleaseLink,
  type YouTubeThumbnailProvenance,
  type YouTubeThumbnailSet,
  type YoutubeThumbnailVersion,
  type YoutubeVideo,
  type YoutubeVideoMetricSnapshot,
  type YoutubeVideoReleaseLink,
  youtubeMatchSourceEnum,
  youtubeMetricWindowEnum,
  youtubeReleaseLinkStatusEnum,
  youtubeThumbnailApprovalEnum,
  youtubeThumbnailKindEnum,
  youtubeThumbnailVersions,
  youtubeVideoContentTypeEnum,
  youtubeVideoMetricSnapshots,
  youtubeVideoReleaseLinks,
  youtubeVideos,
} from './youtube-library';
