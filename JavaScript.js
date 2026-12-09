'use strict';

const MAX_EXAM_SIZE = 15 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'gif'];

function getSupabaseClient() {
    if (!window.supabase?.createClient || !window.SUPABASE_CONFIG) {
        throw new Error('Le service Supabase ne s’est pas chargé. Vérifiez votre connexion Internet puis rechargez la page.');
    }
    const { url, publishableKey } = window.SUPABASE_CONFIG;
    if (!url || !publishableKey) {
        throw new Error('La configuration Supabase est incomplète.');
    }
    return window.supabase.createClient(url, publishableKey);
}

function encodeMetadata(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeMetadata(value) {
    try {
        const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
        const binary = atob(base64);
        const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
        return new TextDecoder().decode(bytes);
    } catch {
        return '';
    }
}

function initializeExamUploader() {
    const { level, program } = document.body.dataset;
    if (!level || !program) return;

    const returnLink = document.querySelector('.return-link');
    const documentSection = document.querySelector('[aria-labelledby="documents-title"]');
    const imageSection = document.querySelector('[aria-labelledby="images-title"]');
    if (!returnLink || !documentSection || !imageSection) return;

    document.querySelector('.upload-help')?.remove();

    const panel = document.createElement('section');
    panel.className = 'web-upload-panel';
    panel.setAttribute('aria-labelledby', 'web-upload-title');
    panel.innerHTML = `
        <h2 id="web-upload-title">Ajouter une épreuve</h2>
        <p class="web-upload-intro">Déposez un sujet PDF ou une image. Après l’envoi, le fichier sera disponible aux visiteurs sur toutes leurs machines.</p>
        <form class="web-upload-form">
            <label>Nom de l’épreuve
                <input name="title" type="text" maxlength="100" required placeholder="Ex. Examen d’anatomie">
            </label>
            <label>Matière / année (facultatif)
                <input name="details" type="text" maxlength="100" placeholder="Ex. Anatomie · 2024">
            </label>
            <label class="web-file-field">Fichier PDF ou image
                <input name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/gif,.pdf,.jpg,.jpeg,.png,.webp,.gif" required>
                <span class="web-file-hint">PDF, JPG, PNG, WEBP ou GIF · 15 Mo maximum</span>
            </label>
            <button class="web-upload-button" type="submit">Envoyer l’épreuve</button>
        </form>
        <p class="web-upload-status" aria-live="polite" role="status"></p>
        <p class="web-upload-disclaimer"><strong>À savoir :</strong> les fichiers envoyés sont publics et ne peuvent pas être supprimés depuis le site. N’envoyez aucun document contenant des données personnelles ou confidentielles. Les responsables peuvent supprimer un fichier depuis le tableau de bord Supabase.</p>
    `;
    returnLink.insertAdjacentElement('afterend', panel);

    const documentList = document.createElement('div');
    documentList.className = 'web-upload-list';
    documentList.setAttribute('aria-live', 'polite');
    documentSection.append(documentList);

    const imageList = document.createElement('div');
    imageList.className = 'web-upload-image-list';
    imageSection.append(imageList);

    const form = panel.querySelector('form');
    const status = panel.querySelector('.web-upload-status');
    const submitButton = panel.querySelector('button[type="submit"]');
    let supabaseClient;

    const setStatus = (message, isError = false) => {
        status.textContent = message;
        status.classList.toggle('is-error', isError);
    };

    const getFileMetadata = (file) => {
        const [timeAndId, encodedTitle, encodedDetails] = file.name.split('.');
        return {
            title: decodeMetadata(encodedTitle || '') || file.name,
            details: decodeMetadata(encodedDetails || ''),
            timestamp: Number((timeAndId || '').split('-')[0]) || 0
        };
    };

    const renderRecords = async () => {
        documentList.replaceChildren();
        imageList.replaceChildren();
        try {
            supabaseClient ||= getSupabaseClient();
            const folder = `${level}/${program}`;
            const { data: files, error } = await supabaseClient.storage
                .from(window.SUPABASE_CONFIG.bucket)
                .list(folder, { limit: 100, sortBy: { column: 'created_at', order: 'desc' } });
            if (error) throw error;

            const records = (files || []).filter((file) => file.name && !file.name.startsWith('.'));
            const pdfRecords = records.filter((file) => file.name.toLowerCase().endsWith('.pdf'));
            const imageRecords = records.filter((file) => !file.name.toLowerCase().endsWith('.pdf'));

            const documentEmpty = documentSection.querySelector('.resource-empty');
            const imageEmpty = imageSection.querySelector('.resource-empty');
            if (documentEmpty) documentEmpty.hidden = pdfRecords.length > 0;
            if (imageEmpty) imageEmpty.hidden = imageRecords.length > 0;

            const ordered = (items) => [...items].sort((first, second) => (
                getFileMetadata(second).timestamp - getFileMetadata(first).timestamp
            ));

            ordered(pdfRecords).forEach((file) => {
                const path = `${folder}/${file.name}`;
                const { data } = supabaseClient.storage.from(window.SUPABASE_CONFIG.bucket).getPublicUrl(path);
                const metadata = getFileMetadata(file);
                const card = document.createElement('a');
                card.className = 'resource-card';
                card.href = data.publicUrl;
                card.target = '_blank';
                card.rel = 'noopener noreferrer';

                const icon = document.createElement('span');
                icon.className = 'resource-icon';
                icon.textContent = 'PDF';
                icon.setAttribute('aria-hidden', 'true');
                const copy = document.createElement('span');
                copy.className = 'resource-card-copy';
                const title = document.createElement('strong');
                title.textContent = metadata.title;
                const details = document.createElement('span');
                details.textContent = metadata.details || 'Ouvrir le document';
                copy.append(title, details);
                card.append(icon, copy);
                documentList.append(card);
            });

            ordered(imageRecords).forEach((file) => {
                const path = `${folder}/${file.name}`;
                const { data } = supabaseClient.storage.from(window.SUPABASE_CONFIG.bucket).getPublicUrl(path);
                const metadata = getFileMetadata(file);
                const figure = document.createElement('figure');
                figure.className = 'exam-image';
                const image = document.createElement('img');
                image.src = data.publicUrl;
                image.alt = metadata.title;
                const caption = document.createElement('figcaption');
                caption.textContent = metadata.details ? `${metadata.title} · ${metadata.details}` : metadata.title;
                figure.append(image, caption);
                imageList.append(figure);
            });
        } catch (error) {
            setStatus(`Impossible de charger les épreuves Supabase : ${error.message || 'vérifiez la configuration et les règles SQL.'}`, true);
        }
    };

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const formData = new FormData(form);
        const file = formData.get('file');
        const title = String(formData.get('title') || '').trim();
        const details = String(formData.get('details') || '').trim();

        if (!(file instanceof File) || file.size === 0) {
            setStatus('Choisissez un fichier avant de continuer.', true);
            return;
        }
        if (file.size > MAX_EXAM_SIZE) {
            setStatus('Le fichier dépasse la limite de 15 Mo.', true);
            return;
        }

        const extension = file.name.split('.').pop().toLowerCase();
        const allowedMimeTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        if (!ALLOWED_EXTENSIONS.includes(extension) || (file.type && !allowedMimeTypes.includes(file.type))) {
            setStatus('Format non accepté. Choisissez un PDF ou une image JPG, PNG, WEBP ou GIF.', true);
            return;
        }

        submitButton.disabled = true;
        setStatus('Envoi vers le stockage Supabase…');
        try {
            supabaseClient ||= getSupabaseClient();
            const safeExtension = extension === 'jpeg' ? 'jpg' : extension;
            const filename = `${Date.now()}-${crypto.randomUUID()}.${encodeMetadata(title)}.${encodeMetadata(details)}.${safeExtension}`;
            const path = `${level}/${program}/${filename}`;
            const { error } = await supabaseClient.storage
                .from(window.SUPABASE_CONFIG.bucket)
                .upload(path, file, { contentType: file.type || undefined, upsert: false });
            if (error) throw error;

            form.reset();
            setStatus('Épreuve envoyée et publiée. Elle est désormais visible par les visiteurs.');
            await renderRecords();
        } catch (error) {
            setStatus(`Échec de l’envoi : ${error.message || 'vérifiez les règles de stockage Supabase.'}`, true);
        } finally {
            submitButton.disabled = false;
        }
    });

    renderRecords();
}

function initializeCatalogueSearch() {
    const searchInput = document.getElementById('recherche');
    const clearButton = document.getElementById('effacer-recherche');
    const resultCount = document.getElementById('resultats-recherche');
    const emptyState = document.getElementById('aucun-resultat');
    const detailsElements = Array.from(document.querySelectorAll('.level-card'));
    if (!searchInput || !clearButton || !resultCount || !emptyState) return;

    const initialOpenStates = detailsElements.map((details) => details.open);
    const normalize = (value) => value
        .toLocaleLowerCase('fr')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();

    const filterCatalogue = () => {
        const query = normalize(searchInput.value);
        let totalVisible = 0;

        detailsElements.forEach((details, index) => {
            const summaryText = details.querySelector('summary')?.innerText || '';
            const groupText = details.closest('.level-group')?.querySelector('.group-heading')?.innerText || '';
            const levelMatches = query && normalize(`${summaryText} ${groupText}`).includes(query);
            const programCards = Array.from(details.querySelectorAll('.program-card'));
            let visibleInLevel = 0;

            programCards.forEach((card) => {
                const searchableText = normalize(`${card.innerText} ${card.dataset.search || ''} ${summaryText} ${groupText}`);
                const isVisible = !query || Boolean(levelMatches) || searchableText.includes(query);
                card.hidden = !isVisible;
                if (isVisible) visibleInLevel += 1;
            });

            details.hidden = visibleInLevel === 0;
            totalVisible += visibleInLevel;
            if (query && visibleInLevel > 0) details.open = true;
            else if (!query) details.open = initialOpenStates[index];
        });

        document.querySelectorAll('.level-group').forEach((group) => {
            group.hidden = !Array.from(group.querySelectorAll('.level-card')).some((details) => !details.hidden);
        });
        clearButton.hidden = searchInput.value.length === 0;
        emptyState.hidden = totalVisible !== 0;
        resultCount.textContent = query
            ? `${totalVisible} filière${totalVisible > 1 ? 's' : ''} trouvée${totalVisible > 1 ? 's' : ''}`
            : '';
    };

    searchInput.addEventListener('input', filterCatalogue);
    clearButton.addEventListener('click', () => {
        searchInput.value = '';
        filterCatalogue();
        searchInput.focus();
    });
}

document.addEventListener('DOMContentLoaded', () => {
    initializeCatalogueSearch();
    initializeExamUploader();
});
