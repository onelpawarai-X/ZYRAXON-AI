// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createSignal, For, Show } from "solid-js"
import { useLanguage } from "@/context/language"
import { useSubscription } from "@/context/subscription"
import {
  openStripeCheckout,
  isStripeReady,
  TIER_ORDER,
  SUBSCRIPTION_PLANS,
  type SubscriptionTier,
} from "@/utils/subscription-store"

const TIER_COLORS: Record<SubscriptionTier, string> = {
  free: "#8b93a7",
  pro: "#12b886",
  max: "#8b5cf6",
  ultra: "#f97316",
}

/** A tier reads the same on a white sheet and on the dark shell: the hue drives a
 *  wash, a border and an ink mixed towards the theme's own text colour. */
function tierStyle(tier: SubscriptionTier) {
  const color = TIER_COLORS[tier]
  return {
    "--tier": color,
    "--tier-solid": color,
    "--tier-ink": `color-mix(in srgb, ${color} 72%, var(--v2-text-text-base))`,
    "--tier-border": `color-mix(in srgb, ${color} 30%, transparent)`,
    "--tier-wash": `color-mix(in srgb, ${color} 12%, transparent)`,
  }
}

const TIER_DURATION: Record<string, { labelKey: string; price: number }> = {
  pro: { labelKey: "subscription.duration.days15", price: 5 },
  max: { labelKey: "subscription.duration.months2", price: 15 },
  ultra: { labelKey: "subscription.duration.year1", price: 99 },
}

/** Which tone an activation message carries, so the badge colour is driven by the
 *  result rather than by matching words inside a translated string. */
type CodeTone = "error" | "success" | "info"

export function SettingsSubscription() {
  const subscription = useSubscription()
  const language = useLanguage()
  const t = (key: string, params?: Record<string, string | number>) => language.t(key as never, params as never)
  const [code, setCode] = createSignal("")
  const [codeMessage, setCodeMessage] = createSignal("")
  const [codeTone, setCodeTone] = createSignal<CodeTone>("info")
  const [showSuccess, setShowSuccess] = createSignal(false)
  const [isVerifying, setIsVerifying] = createSignal(false)

  const currentTier = (): SubscriptionTier => subscription.tier()
  const currentPlan = () => SUBSCRIPTION_PLANS[currentTier()]
  const daysRemaining = () => subscription.daysRemaining()

  async function handleActivateCode() {
    const val = code().trim()
    if (!val) {
      setCodeTone("error")
      setCodeMessage(t("subscription.license.error.empty"))
      return
    }

    setIsVerifying(true)
    setCodeTone("info")
    setCodeMessage(t("subscription.license.verifying.server"))

    try {
      const result = await subscription.activateWithCode(val)
      setCodeTone(result.success ? "success" : "error")
      setCodeMessage(t(result.messageKey, result.params))
      if (result.success) {
        setCode("")
        setShowSuccess(true)
        setTimeout(() => setShowSuccess(false), 4000)
      }
    } finally {
      setIsVerifying(false)
      setTimeout(() => setCodeMessage(""), 6000)
    }
  }

  function handleStripePay(tier: SubscriptionTier) {
    if (isStripeReady()) {
      openStripeCheckout(tier)
      return
    }
    setCodeTone("info")
    setCodeMessage(t("subscription.stripe.notConfigured"))
    setTimeout(() => setCodeMessage(""), 3000)
  }

  function handleReset() {
    subscription.resetToFree()
  }

  return (
    <>
      <div class="settings-v2-tab-header">
        <h2 class="settings-v2-tab-title">{t("subscription.plans")}</h2>
      </div>

      <div class="settings-v2-tab-body">
        <div class="settings-sub">
          <Show when={subscription.restoreProblem()}>
            {(problem) => (
              <div class="settings-sub-message" data-tone="error">
                {t("subscription.restore.problem", { reason: problem() })}
              </div>
            )}
          </Show>

          <div class="settings-sub-hero" style={tierStyle(currentTier())}>
            <div class="settings-sub-hero-mark">{currentPlan().name[0]}</div>
            <div class="settings-sub-hero-body">
              <div class="settings-sub-hero-title">
                {t("subscription.currentPlan", { plan: currentPlan().name })}
                <Show when={daysRemaining() !== null}>
                  <span class="settings-sub-hero-note">
                    {t("subscription.daysRemaining", { days: daysRemaining() ?? 0 })}
                  </span>
                </Show>
                <Show when={subscription.isPermanentUnlock()}>
                  <span class="settings-sub-hero-note">{t("subscription.admin.permanentUnlock")}</span>
                </Show>
              </div>
              <div class="settings-sub-hero-detail">{currentPlan().description}</div>
              <div class="settings-sub-hero-stats">
                <span class="settings-sub-stat">
                  <strong>{currentPlan().toolCount}</strong>
                  {t("subscription.details.tools")}
                </span>
                <span class="settings-sub-stat">
                  <strong>
                    {currentPlan().maxAgents === -1
                      ? t("subscription.unlimited")
                      : currentPlan().maxAgents}
                  </strong>
                  {t("subscription.plan.agents")}
                </span>
                <span class="settings-sub-stat">
                  <strong>{currentPlan().memoryOptimization}</strong>
                  {t("subscription.memory")}
                </span>
              </div>
            </div>
          </div>

          <div class="settings-sub-grid">
            <For each={TIER_ORDER}>
              {(tierId) => {
                const plan = SUBSCRIPTION_PLANS[tierId]
                const isCurrent = currentTier() === tierId
                const priced = TIER_DURATION[tierId]
                return (
                  <div class="settings-sub-plan" data-current={isCurrent} style={tierStyle(tierId)}>
                    <div class="settings-sub-plan-name">
                      {plan.name}
                      <Show when={isCurrent}>
                        <span class="settings-sub-plan-badge">{t("subscription.badge.current")}</span>
                      </Show>
                    </div>

                    <div class="settings-sub-price">
                      ${priced?.price ?? plan.price}
                      <span>
                        {tierId === "free"
                          ? t("subscription.duration.forever")
                          : priced
                            ? t(priced.labelKey)
                            : t(`subscription.duration.${tierId}`)}
                      </span>
                    </div>

                    <div class="settings-sub-plan-summary">
                      {t("subscription.plan.summary", {
                        tools: plan.toolCount,
                        agents:
                          plan.maxAgents === -1 ? t("subscription.unlimited") : plan.maxAgents,
                        memory: plan.memoryOptimization,
                      })}
                    </div>

                    <div class="settings-sub-features">
                      <For each={plan.features.slice(0, 5)}>
                        {(feature) => (
                          <div class="settings-sub-feature">
                            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                              <path
                                d="M3 8.5L6.2 11.5L13 4.5"
                                stroke="currentColor"
                                stroke-width="1.6"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                            </svg>
                            <span>{feature}</span>
                          </div>
                        )}
                      </For>
                      <Show when={plan.features.length > 5}>
                        <div class="settings-sub-more">
                          {t("subscription.features.more", { count: plan.features.length - 5 })}
                        </div>
                      </Show>
                    </div>

                    <Show when={!isCurrent && tierId !== "free"}>
                      <button
                        type="button"
                        class="settings-sub-cta"
                        data-variant="solid"
                        onClick={() => handleStripePay(tierId)}
                      >
                        {t("subscription.cta.buy", {
                          plan: plan.name,
                          price: priced?.price ?? plan.price,
                          label: priced ? t(priced.labelKey) : t("subscription.duration.months2"),
                        })}
                      </button>
                    </Show>

                    <Show when={isCurrent || tierId === "free"}>
                      <button type="button" class="settings-sub-cta" disabled>
                        {t("subscription.badge.active")}
                      </button>
                    </Show>
                  </div>
                )
              }}
            </For>
          </div>

          <div class="settings-sub-card">
            <div class="settings-sub-card-title">{t("subscription.license.title")}</div>
            <p class="settings-sub-card-text">{t("subscription.license.description")}</p>
            <p class="settings-sub-card-text">
              {t("subscription.license.need.before")}{" "}
              <a
                href="https://zyraxon-group-x.lovable.app/payment"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("subscription.license.need.link")}
              </a>{" "}
              {t("subscription.license.need.after")}
            </p>
            <div class="settings-sub-form">
              <input
                type="text"
                value={code()}
                onInput={(event) => setCode(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") handleActivateCode()
                }}
                placeholder={t("subscription.license.placeholder")}
                disabled={isVerifying()}
                class="settings-sub-input"
              />
              <button
                type="button"
                onClick={handleActivateCode}
                disabled={isVerifying()}
                class="settings-sub-submit"
              >
                {isVerifying() ? t("subscription.license.verifying") : t("subscription.license.button")}
              </button>
            </div>
            <Show when={codeMessage()}>
              <div class="settings-sub-message" data-tone={codeTone()}>
                {codeMessage()}
              </div>
            </Show>
            <Show when={showSuccess()}>
              <div class="settings-sub-message" data-tone="success">
                {t("subscription.license.toast", { tools: currentPlan().toolCount })}
              </div>
            </Show>
          </div>

          <Show when={currentTier() !== "free"}>
            <div class="settings-sub-card">
              <div class="settings-sub-card-title">{t("subscription.details")}</div>
              <div class="settings-sub-details">
                <div>
                  <div class="settings-sub-detail-label">{t("subscription.details.plan")}</div>
                  <div class="settings-sub-detail-value">{currentPlan().name}</div>
                </div>
                <div>
                  <div class="settings-sub-detail-label">{t("subscription.details.price")}</div>
                  <div class="settings-sub-detail-value">${currentPlan().price}</div>
                </div>
                <div>
                  <div class="settings-sub-detail-label">{t("subscription.details.tools")}</div>
                  <div class="settings-sub-detail-value">{currentPlan().toolCount}</div>
                </div>
                <div>
                  <div class="settings-sub-detail-label">{t("subscription.details.memory")}</div>
                  <div class="settings-sub-detail-value">{currentPlan().memoryOptimization}</div>
                </div>
                <div>
                  <div class="settings-sub-detail-label">{t("subscription.details.expiry")}</div>
                  <div class="settings-sub-detail-value">
                    {daysRemaining() !== null
                      ? t("subscription.daysRemaining", { days: daysRemaining() ?? 0 })
                      : t("subscription.details.never")}
                  </div>
                </div>
                <div>
                  <div class="settings-sub-detail-label">{t("subscription.details.type")}</div>
                  <div class="settings-sub-detail-value">
                    {subscription.secretCode() ? t("subscription.type.cloud") : t("subscription.type.free")}
                  </div>
                </div>
              </div>
            </div>
          </Show>

          <button type="button" onClick={handleReset} class="settings-sub-reset">
            {t("subscription.reset")}
          </button>
        </div>
      </div>
    </>
  )
}
