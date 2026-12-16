// utils/fallbackRunner.js

/**
 * Exécute une chaîne de providers (APIs, fonctions) avec fallback automatique.
 * Chaque provider est une fonction async. Si elle échoue, on passe au suivant.
 * 
 * @param {Array<{name: string, fn: Function}>} providers - Liste ordonnée de providers
 * @param {Function} onSuccess - Appelé quand un provider réussit (optionnel)
 * @param {Function} onAllFailed - Appelé quand tous échouent (optionnel)
 * @param {Object} options - { stopOnFirstSuccess: true, delayBetweenMs: 500 }
 * @returns {Promise<{result: any, provider: string, allErrors: Array}>}
 */
async function fallbackRunner(providers, options = {}) {
    const {
        stopOnFirstSuccess = true,
        delayBetweenMs = 300,
        onAttempt = null,
    } = options;

    const allErrors = [];
    let lastResult = null;

    for (let i = 0; i < providers.length; i++) {
        const provider = providers[i];
        try {
            if (onAttempt) onAttempt(provider.name, i, providers.length);
            console.log(`🔄 [${i + 1}/${providers.length}] Trying ${provider.name}...`);
            const result = await provider.fn();
            console.log(`✅ ${provider.name} succeeded`);
            lastResult = { result, provider: provider.name, allErrors };

            if (stopOnFirstSuccess) {
                return lastResult;
            }
        } catch (err) {
            console.warn(`⚠️ ${provider.name} failed: ${err.message}`);
            allErrors.push({ provider: provider.name, error: err.message });

            if (delayBetweenMs > 0 && i < providers.length - 1) {
                await new Promise(r => setTimeout(r, delayBetweenMs));
            }
        }
    }

    if (lastResult) return lastResult;
    throw new Error(`All providers failed:\n${allErrors.map(e => `• ${e.provider}: ${e.error}`).join('\n')}`);
}

/**
 * Version "step" : exécute une chaîne d'étapes séquentielles avec fallback par étape.
 * Chaque étape a son propre tableau de providers. Si une étape échoue entièrement,
 * on peut soit arrêter, soit continuer avec l'étape suivante.
 * 
 * @param {Array<{stepName: string, providers: Array, required: boolean}>} steps
 * @returns {Promise<{results: Object, errors: Array}>}
 */
async function stepFallback(steps) {
    const results = {};
    const errors = [];

    for (const step of steps) {
        try {
            const { result, provider } = await fallbackRunner(step.providers, {
                stopOnFirstSuccess: true,
                delayBetweenMs: 200,
            });
            results[step.stepName] = { result, provider };
            console.log(`✅ Step "${step.stepName}" OK via ${provider}`);
        } catch (err) {
            console.error(`❌ Step "${step.stepName}" failed: ${err.message}`);
            errors.push({ step: step.stepName, error: err.message });
            if (step.required !== false) {
                throw new Error(`Required step "${step.stepName}" failed: ${err.message}`);
            }
        }
    }

    return { results, errors };
}

module.exports = { fallbackRunner, stepFallback };