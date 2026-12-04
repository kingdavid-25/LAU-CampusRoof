
// ========================================
// LAU CAMPUSROOF - 2026 UPGRADE
// Firebase Authentication, Firestore, Storage
// ========================================

import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';

import {
    getAuth,
    browserLocalPersistence,
    createUserWithEmailAndPassword,
    onAuthStateChanged,
    sendPasswordResetEmail,
    setPersistence,
    signInWithEmailAndPassword,
    signOut,
    updateProfile,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';

import {
    getFirestore,
    collection,
    addDoc,
    getDocs,
    doc,
    updateDoc,
    deleteDoc,
    serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

import {
    getStorage,
    ref,
    uploadBytes,
    getDownloadURL,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js';

// ========================================
// FIREBASE CONFIGURATION
// ========================================

const firebaseConfig = {
    apiKey: 'AIzaSyA65P8Qp_YmvhARxl1Nbeui3oaGXV_bkog',
    authDomain: 'lau-campusroof.firebaseapp.com',
    projectId: 'lau-campusroof',
    storageBucket: 'lau-campusroof.firebasestorage.app',
    messagingSenderId: '315368223020',
    appId: '1:315368223020:web:2110f9825e3b8ce69f3c89',
    measurementId: 'G-632RY5K084',
};

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);
const storage = getStorage(firebaseApp);

// ========================================
// APP SETUP
// ========================================

const $ = (selector) => document.querySelector(selector);

const authModal = bootstrap.Modal.getOrCreateInstance($('#authModal'));
const propertyModal = bootstrap.Modal.getOrCreateInstance($('#propertyModal'));
const detailsModal = bootstrap.Modal.getOrCreateInstance($('#detailsModal'));

const PAGE_SIZE = 9;
const MAX_IMAGES = 5;
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const FAVORITES_KEY = 'campusroof.favorites';
const RECENT_KEY = 'campusroof.recent';

let currentUser = null;
let listings = [];
let editListingId = null;
let currentDetailsId = null;
let authMode = 'login';
let messageTimeout;
let currentPage = 1;
let showingFavorites = false;
let isLoading = false;

// ========================================
// LOCAL BROWSER DATA
// ========================================

function readLocalData(key, fallback) {
    try {
        const saved = localStorage.getItem(key);
        return saved ? JSON.parse(saved) : fallback;
    } catch {
        return fallback;
    }
}

function writeLocalData(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
        console.warn('Could not save browser data:', error);
    }
}

let favorites = readLocalData(FAVORITES_KEY, []);
let recentlyViewed = readLocalData(RECENT_KEY, []);

if (!Array.isArray(favorites)) favorites = [];
if (!Array.isArray(recentlyViewed)) recentlyViewed = [];

// ========================================
// COPYRIGHT YEAR
// ========================================

function getday() {
    const copyright = $('#copyright');

    if (copyright) {
        const year = new Date().getFullYear();
        copyright.textContent =
            `© ${year} LAU CampusRoof. All Rights Reserved.`;
    }
}

// ========================================
// MESSAGE FUNCTION
// ========================================

function showMessage(message, isError = false) {
    const messageBox = $('#appMessage');
    if (!messageBox) return;

    messageBox.textContent = message;
    messageBox.classList.toggle('is-error', isError);
    messageBox.hidden = false;

    window.clearTimeout(messageTimeout);

    messageTimeout = window.setTimeout(() => {
        messageBox.hidden = true;
    }, 5000);
}

// ========================================
// AUTHENTICATION MODE
// ========================================

function setAuthMode(mode) {
    authMode = mode;

    const registering = mode === 'register';

    $('#nameField').hidden = !registering;
    $('#displayName').required = registering;

    $('#authPassword').autocomplete = registering
        ? 'new-password'
        : 'current-password';

    $('#authModalTitle').textContent = registering
        ? 'Create your account'
        : 'Sign in';

    $('#authSubmit').textContent = registering
        ? 'Create account'
        : 'Sign in';

    $('#resetPasswordButton').hidden = registering;

    $('#authError').hidden = true;
    $('#authError').classList.remove('form-success');
    $('#authError').classList.add('form-error');

    document.querySelectorAll('[data-auth-mode]').forEach((button) => {
        button.classList.toggle(
            'active',
            button.dataset.authMode === mode
        );
    });
}

// ========================================
// USER INFORMATION
// ========================================

function toCampusUser(user) {
    return {
        id: user.uid,
        name: user.displayName || user.email?.split('@')[0] || 'Student',
        email: user.email || '',
    };
}

// ========================================
// UPDATE ACCOUNT UI
// ========================================

function updateAuthUI() {
    const signedIn = Boolean(currentUser);

    $('#signInItem').classList.toggle('d-none', signedIn);
    $('#signOutItem').classList.toggle('d-none', !signedIn);

    $('#welcomeName').textContent = signedIn
        ? `Welcome back, ${currentUser.name}`
        : '';

    $('#welcomeEmail').textContent = signedIn
        ? currentUser.email
        : '';

    $('#userStatus').hidden = !signedIn;
    $('#dashboardSection').hidden = !signedIn;

    renderListings();
    renderDashboard();
}

// ========================================
// PRICE FORMAT
// ========================================

function formatPrice(value) {
    return new Intl.NumberFormat('en-NG', {
        style: 'currency',
        currency: 'NGN',
        maximumFractionDigits: 0,
    }).format(Number(value) || 0);
}

// ========================================
// SAFE HTML ELEMENT CREATION
// ========================================

function element(tagName, className, text) {
    const node = document.createElement(tagName);

    if (className) node.className = className;

    if (text !== undefined) {
        node.textContent = text;
    }

    return node;
}

// ========================================
// LOAD PROPERTIES FROM FIRESTORE
// ========================================

async function loadListings() {
    if (isLoading) return;

    isLoading = true;

    try {
        const snapshot = await getDocs(collection(db, 'properties'));

        listings = snapshot.docs.map((propertyDocument) => ({
            id: propertyDocument.id,
            data: propertyDocument.data(),
        }));

        listings.sort((a, b) => {
            const aTime = a.data.createdAt?.toMillis?.() || 0;
            const bTime = b.data.createdAt?.toMillis?.() || 0;
            return bTime - aTime;
        });

        // Remove favourites and recently viewed IDs that no longer exist.
        const validIds = new Set(listings.map((item) => item.id));

        favorites = favorites.filter((id) => validIds.has(id));
        recentlyViewed = recentlyViewed.filter((id) => validIds.has(id));

        writeLocalData(FAVORITES_KEY, favorites);
        writeLocalData(RECENT_KEY, recentlyViewed);

        renderListings();
        renderDashboard();
        renderRecentListings();
        updateFavoriteCount();
        updatePublicStats();

    } catch (error) {
        console.error('Firestore loading error:', error);

        showMessage(
            'Could not load properties. Check your connection and Firestore rules.',
            true
        );
    } finally {
        isLoading = false;
    }
}

// ========================================
// SEARCH, FILTER AND SORT
// ========================================

function getFilteredListings() {
    const location = $('#locationSearch').value.trim().toLowerCase();
    const maxPriceText = $('#priceFilter').value;
    const maxPrice = Number(maxPriceText);
    const bedroomFilter = $('#bedroomFilter').value;
    const sortFilter = $('#sortFilter').value;

    let result = listings.filter(({ id, data }) => {
        const searchableText = [
            data.title,
            data.location,
            data.description,
        ].join(' ').toLowerCase();

        const matchesLocation = !location ||
            searchableText.includes(location);

        const matchesPrice = !maxPriceText ||
            Number(data.price) <= maxPrice;

        const matchesBedrooms = !bedroomFilter ||
            (bedroomFilter === '4'
                ? Number(data.bedrooms) >= 4
                : Number(data.bedrooms) === Number(bedroomFilter));

        const matchesFavorites = !showingFavorites ||
            favorites.includes(id);

        return matchesLocation &&
            matchesPrice &&
            matchesBedrooms &&
            matchesFavorites;
    });

    if (sortFilter === 'price-low') {
        result.sort((a, b) => Number(a.data.price) - Number(b.data.price));
    } else if (sortFilter === 'price-high') {
        result.sort((a, b) => Number(b.data.price) - Number(a.data.price));
    } else {
        result.sort((a, b) => {
            const aTime = a.data.createdAt?.toMillis?.() || 0;
            const bTime = b.data.createdAt?.toMillis?.() || 0;
            return bTime - aTime;
        });
    }

    return result;
}

// ========================================
// FAVOURITES
// ========================================

function isFavorite(id) {
    return favorites.includes(id);
}

function toggleFavorite(id) {
    if (isFavorite(id)) {
        favorites = favorites.filter((item) => item !== id);
        showMessage('Removed from your favourites.');
    } else {
        favorites.push(id);
        showMessage('Added to your favourites.');
    }

    writeLocalData(FAVORITES_KEY, favorites);

    updateFavoriteCount();
    renderListings();
    renderDashboard();
    renderRecentListings();
}

function updateFavoriteCount() {
    $('#favoriteCount').textContent = favorites.length;
}

// ========================================
// PROPERTY CARD
// ========================================

function createPropertyCard(id, data) {
    const card = element('article', 'property-card');

    const art = element('div', 'property-art listing-art-0');

    if (Array.isArray(data.images) && data.images.length > 0) {
        const image = element('img');
        image.src = data.images[0];
        image.alt = `Photo of ${data.title || 'property'}`;
        image.loading = 'lazy';
        image.referrerPolicy = 'no-referrer';
        art.append(image);

        if (data.images.length > 1) {
            art.append(element('span', 'listing-badge', `${data.images.length} photos`));
        }
    } else {
        art.append(element('span', '', '⌂'));
    }

    const favoriteButton = element(
        'button',
        `favorite-toggle ${isFavorite(id) ? 'is-favorite' : ''}`,
        isFavorite(id) ? '♥' : '♡'
    );

    favoriteButton.type = 'button';
    favoriteButton.setAttribute(
        'aria-label',
        isFavorite(id) ? 'Remove from favourites' : 'Add to favourites'
    );

    favoriteButton.addEventListener('click', () => toggleFavorite(id));
    art.append(favoriteButton);

    const body = element('div', 'property-card-body');
    const heading = element('div', 'property-card-heading');

    heading.append(element('h3', '', data.title || 'Untitled property'));

    const detailsButton = element('button', 'details-button', 'View details');
    detailsButton.type = 'button';

    detailsButton.addEventListener('click', () => {
        showDetails(id, data);
    });

    heading.append(detailsButton);

    const location = element(
        'p',
        'property-location',
        `⌖ ${data.location || 'Location not provided'}`
    );

    const facts = element('div', 'property-facts');

    facts.append(
        element(
            'span',
            '',
            `🛏 ${data.bedrooms || 0} ${Number(data.bedrooms) === 1 ? 'bedroom' : 'bedrooms'}`
        )
    );

    facts.append(
        element('span', '', `${formatPrice(data.price)} / month`)
    );

    const bottom = element('div', 'property-card-bottom');

    bottom.append(
        element('span', 'property-owner', `Listed by ${data.ownerName || 'CampusRoof user'}`)
    );

    if (currentUser && currentUser.id === data.ownerId) {
        const actions = element('div', 'listing-actions');

        const editButton = element('button', 'btn btn-sm btn-outline-success', 'Edit');
        editButton.type = 'button';
        editButton.addEventListener('click', () => openEditForm(id, data));

        const deleteButton = element('button', 'btn btn-sm btn-outline-danger', 'Delete');
        deleteButton.type = 'button';
        deleteButton.addEventListener('click', () => deleteListing(id, data.title));

        actions.append(editButton, deleteButton);
        bottom.append(actions);
    }

    body.append(heading, location, facts, bottom);
    card.append(art, body);

    return card;
}

// ========================================
// DISPLAY PROPERTY LISTINGS
// ========================================

function renderListings() {
    const grid = $('#propertyGrid');
    if (!grid) return;

    const filtered = getFilteredListings();

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

    if (currentPage > totalPages) currentPage = totalPages;

    const start = (currentPage - 1) * PAGE_SIZE;
    const pageItems = filtered.slice(start, start + PAGE_SIZE);

    grid.replaceChildren();

    pageItems.forEach(({ id, data }) => {
        grid.append(createPropertyCard(id, data));
    });

    $('#resultCount').textContent =
        `${filtered.length} ${filtered.length === 1 ? 'property' : 'properties'} found`;

    $('#emptyState').hidden = filtered.length > 0;

    $('#emptyTitle').textContent = showingFavorites
        ? 'No favourite properties yet'
        : listings.length
            ? 'No properties match your search'
            : 'No properties listed yet';

    $('#emptyDescription').textContent = showingFavorites
        ? 'Tap the heart on a property to save it here.'
        : listings.length
            ? 'Try changing your search or clearing your filters.'
            : 'Sign in and share the first property listing.';

    $('#pagination').hidden = filtered.length <= PAGE_SIZE;
    $('#pageIndicator').textContent = `Page ${currentPage} of ${totalPages}`;
    $('#previousPage').disabled = currentPage <= 1;
    $('#nextPage').disabled = currentPage >= totalPages;

    $('#listingViewLabel').textContent = showingFavorites
        ? 'Your favourite properties'
        : 'All properties';

    $('#showAllListings').hidden = !showingFavorites;
}

// ========================================
// PUBLIC LISTING STATISTICS
// ========================================

function updatePublicStats() {
    $('#totalListingsStat').textContent = listings.length;

    const owners = new Set(
        listings.map((item) => item.data.ownerId).filter(Boolean)
    );

    $('#totalOwnersStat').textContent = owners.size;
}

// ========================================
// LANDLORD DASHBOARD
// ========================================

function renderDashboard() {
    if (!currentUser) return;

    const mine = listings.filter(
        (item) => item.data.ownerId === currentUser.id
    );

    const average = mine.length
        ? mine.reduce((sum, item) => sum + Number(item.data.price || 0), 0) / mine.length
        : 0;

    $('#myListingCount').textContent = mine.length;
    $('#dashboardFavoriteCount').textContent = favorites.length;
    $('#myAveragePrice').textContent = formatPrice(average);
}

// ========================================
// RECENTLY VIEWED
// ========================================

function saveRecentView(id) {
    recentlyViewed = [
        id,
        ...recentlyViewed.filter((item) => item !== id),
    ].slice(0, 6);

    writeLocalData(RECENT_KEY, recentlyViewed);
    renderRecentListings();
}

function renderRecentListings() {
    const section = $('#recentSection');
    const grid = $('#recentGrid');

    if (!section || !grid) return;

    const recent = recentlyViewed
        .map((id) => listings.find((item) => item.id === id))
        .filter(Boolean);

    grid.replaceChildren();

    recent.forEach(({ id, data }) => {
        grid.append(createPropertyCard(id, data));
    });

    section.hidden = recent.length === 0;
}

// ========================================
// PROPERTY DETAILS
// ========================================

function showDetails(id, data) {
    currentDetailsId = id;

    $('#detailsLocation').textContent = data.location || '';
    $('#detailsTitle').textContent = data.title || '';

    $('#detailsMeta').textContent =
        `${formatPrice(data.price)} per month | ${data.bedrooms} ${Number(data.bedrooms) === 1 ? 'bedroom' : 'bedrooms'}`;

    $('#detailsDescription').textContent = data.description || '';
    $('#detailsOwner').textContent =
        `Listed by ${data.ownerName || 'CampusRoof user'}`;

    const gallery = $('#detailsGallery');
    gallery.replaceChildren();

    if (Array.isArray(data.images) && data.images.length) {
        data.images.slice(0, MAX_IMAGES).forEach((url) => {
            const image = element('img');
            image.src = url;
            image.alt = `Property photo: ${data.title || 'accommodation'}`;
            image.loading = 'lazy';
            gallery.append(image);
        });
    } else {
        gallery.append(element('div', 'details-art', '⌂'));
    }

    const emailLink = $('#contactLandlord');

    if (
        data.contactEmail &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.contactEmail)
    ) {
        emailLink.href =
            `mailto:${data.contactEmail}?subject=${encodeURIComponent(`Enquiry about ${data.title || 'a property'}`)}`;

        emailLink.classList.remove('disabled');
        emailLink.removeAttribute('aria-disabled');
    } else {
        emailLink.removeAttribute('href');
        emailLink.classList.add('disabled');
        emailLink.setAttribute('aria-disabled', 'true');
    }

    const whatsappLink = $('#whatsappLandlord');

    if (data.ownerPhone) {
        const phone = data.ownerPhone.replace(/\D/g, '');

        // Convert a Nigerian local 0XXXXXXXXXX number to country code 234.
        const internationalPhone = phone.startsWith('0')
            ? `234${phone.slice(1)}`
            : phone;

        if (/^234\d{10}$/.test(internationalPhone)) {
            whatsappLink.href =
                `https://wa.me/${internationalPhone}?text=${encodeURIComponent(`Hello, I saw your property "${data.title}" on LAU CampusRoof. Is it still available?`)}`;

            whatsappLink.hidden = false;
        } else {
            whatsappLink.hidden = true;
            whatsappLink.removeAttribute('href');
        }
    } else {
        whatsappLink.hidden = true;
        whatsappLink.removeAttribute('href');
    }

    saveRecentView(id);
    detailsModal.show();
}

// ========================================
// ADD PROPERTY
// ========================================

function openAddForm() {
    if (!currentUser) {
        setAuthMode('login');
        authModal.show();
        return;
    }

    editListingId = null;

    $('#propertyForm').reset();
    $('#propertyModalTitle').textContent = 'List a property';
    $('#savePropertyButton').textContent = 'Publish property';
    $('#propertyError').hidden = true;
    $('#imagePreview').replaceChildren();

    propertyModal.show();
}

// ========================================
// EDIT PROPERTY
// ========================================

function openEditForm(id, data) {
    if (!currentUser || currentUser.id !== data.ownerId) {
        showMessage('You can only edit your own listings.', true);
        return;
    }

    editListingId = id;

    $('#propertyModalTitle').textContent = 'Edit your property';
    $('#savePropertyButton').textContent = 'Save changes';

    $('#propertyTitle').value = data.title || '';
    $('#propertyLocation').value = data.location || '';
    $('#propertyPrice').value = data.price ?? '';
    $('#propertyBedrooms').value = data.bedrooms ?? '';
    $('#propertyDescription').value = data.description || '';
    $('#propertyPhone').value = data.ownerPhone || '';

    $('#propertyImages').value = '';
    $('#imagePreview').replaceChildren();

    if (Array.isArray(data.images)) {
        data.images.forEach((url) => {
            const image = element('img');
            image.src = url;
            image.alt = 'Existing property photo';
            $('#imagePreview').append(image);
        });
    }

    $('#propertyError').hidden = true;
    propertyModal.show();
}

// ========================================
// PROPERTY IMAGE PREVIEW
// ========================================

$('#propertyImages').addEventListener('change', () => {
    const files = Array.from($('#propertyImages').files || []);
    const preview = $('#imagePreview');

    preview.replaceChildren();

    if (files.length > MAX_IMAGES) {
        $('#propertyError').textContent = `Choose no more than ${MAX_IMAGES} photos.`;
        $('#propertyError').hidden = false;
        $('#propertyImages').value = '';
        return;
    }

    for (const file of files) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            $('#propertyError').textContent = 'Only JPG, PNG and WebP images are allowed.';
            $('#propertyError').hidden = false;
            $('#propertyImages').value = '';
            preview.replaceChildren();
            return;
        }

        if (file.size > MAX_IMAGE_SIZE) {
            $('#propertyError').textContent = 'Each photo must be 5 MB or smaller.';
            $('#propertyError').hidden = false;
            $('#propertyImages').value = '';
            preview.replaceChildren();
            return;
        }

        const image = element('img');
        image.src = URL.createObjectURL(file);
        image.alt = 'Selected property photo preview';
        preview.append(image);
    }

    $('#propertyError').hidden = true;
});

// ========================================
// UPLOAD PROPERTY IMAGES TO FIREBASE STORAGE
// ========================================

async function uploadPropertyImages(files, ownerId) {
    const uploadedUrls = [];

    for (const file of files) {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const uniqueName = `${Date.now()}_${crypto.randomUUID()}_${safeName}`;

        const imageRef = ref(
            storage,
            `property-images/${ownerId}/${uniqueName}`
        );

        await uploadBytes(imageRef, file, {
            contentType: file.type,
        });

        const downloadUrl = await getDownloadURL(imageRef);
        uploadedUrls.push(downloadUrl);
    }

    return uploadedUrls;
}

// ========================================
// DELETE PROPERTY
// ========================================

async function deleteListing(id, title) {
    if (!currentUser) return;

    const confirmed = window.confirm(
        `Are you sure you want to delete "${title}"? This cannot be undone.`
    );

    if (!confirmed) return;

    try {
        const listing = listings.find((item) => item.id === id);

        if (!listing || listing.data.ownerId !== auth.currentUser?.uid) {
            throw new Error('You can only delete your own listings.');
        }

        await deleteDoc(doc(db, 'properties', id));

        listings = listings.filter((item) => item.id !== id);
        favorites = favorites.filter((item) => item !== id);
        recentlyViewed = recentlyViewed.filter((item) => item !== id);

        writeLocalData(FAVORITES_KEY, favorites);
        writeLocalData(RECENT_KEY, recentlyViewed);

        renderListings();
        renderDashboard();
        renderRecentListings();
        updateFavoriteCount();
        updatePublicStats();

        showMessage('Property deleted successfully.');

    } catch (error) {
        console.error('Delete property error:', error);
        showMessage(error.message || 'Could not delete this property.', true);
    }
}

// ========================================
// REPORT A PROPERTY
// ========================================

$('#reportListingButton').addEventListener('click', async () => {
    if (!currentDetailsId) return;

    if (!currentUser) {
        showMessage('Sign in before reporting a listing.', true);
        detailsModal.hide();
        setAuthMode('login');
        authModal.show();
        return;
    }

    const reason = window.prompt(
        'Why are you reporting this listing? For example: misleading details, suspected scam, or inappropriate content.'
    );

    if (!reason || !reason.trim()) return;

    if (reason.trim().length < 5) {
        showMessage('Please provide a little more detail in your report.', true);
        return;
    }

    try {
        await addDoc(collection(db, 'reports'), {
            propertyId: currentDetailsId,
            reporterId: currentUser.id,
            reason: reason.trim().slice(0, 1000),
            status: 'pending',
            createdAt: serverTimestamp(),
        });

        showMessage('Thank you. Your report has been submitted for review.');

    } catch (error) {
        console.error('Report error:', error);
        showMessage(
            'Could not submit the report. Check the Firestore reports security rule.',
            true
        );
    }
});

// ========================================
// AUTHENTICATION ERRORS
// ========================================

function authErrorMessage(error) {
    if (!error.code) {
        return error.message ||
            'We could not complete that request. Please try again.';
    }

    const messages = {
        'auth/email-already-in-use': 'An account already exists for this email. Try signing in.',
        'auth/invalid-email': 'Enter a valid email address.',
        'auth/weak-password': 'Choose a stronger password.',
        'auth/invalid-credential': 'Email or password is incorrect.',
        'auth/invalid-login-credentials': 'Email or password is incorrect.',
        'auth/user-not-found': 'Email or password is incorrect.',
        'auth/wrong-password': 'Email or password is incorrect.',
        'auth/user-disabled': 'This account is disabled.',
        'auth/too-many-requests': 'Too many attempts. Wait a while and try again.',
        'auth/network-request-failed': 'Check your internet connection.',
        'auth/operation-not-allowed': 'Email/password sign-in is not enabled in Firebase.',
        'auth/unauthorized-domain': 'Add this domain to Firebase Authentication authorized domains.',
    };

    return messages[error.code] || 'We could not complete that request. Please try again.';
}

// ========================================
// REGISTER AND LOGIN
// ========================================

$('#authForm').addEventListener('submit', async (event) => {
    event.preventDefault();

    const submitButton = $('#authSubmit');
    const error = $('#authError');

    const email = $('#authEmail').value.trim();
    const password = $('#authPassword').value;

    submitButton.disabled = true;
    error.hidden = true;

    try {
        await setPersistence(auth, browserLocalPersistence);

        if (authMode === 'register') {
            const name = $('#displayName').value.trim();

            if (!name) {
                throw new Error('Enter your name to create an account.');
            }

            const credential = await createUserWithEmailAndPassword(
                auth,
                email,
                password
            );

            await updateProfile(credential.user, {
                displayName: name,
            });

            currentUser = toCampusUser(credential.user);

        } else {
            const credential = await signInWithEmailAndPassword(
                auth,
                email,
                password
            );

            currentUser = toCampusUser(credential.user);
        }

        authModal.hide();
        $('#authForm').reset();

        updateAuthUI();
        await loadListings();

        showMessage(`Welcome, ${currentUser.name}!`);

    } catch (cause) {
        error.textContent = authErrorMessage(cause);
        error.hidden = false;

    } finally {
        submitButton.disabled = false;
    }
});

// ========================================
// PASSWORD RESET
// ========================================

$('#resetPasswordButton').addEventListener('click', async () => {
    const email = $('#authEmail').value.trim();
    const error = $('#authError');

    if (!email) {
        error.textContent = 'Enter your email address first.';
        error.hidden = false;
        return;
    }

    try {
        await sendPasswordResetEmail(auth, email);
    } catch {
        // Avoid revealing whether an account exists.
    }

    error.textContent =
        'If an account exists for that email, password reset instructions have been sent.';

    error.classList.remove('form-error');
    error.classList.add('form-success');
    error.hidden = false;
});

// ========================================
// LOGOUT
// ========================================

$('#signOutButton').addEventListener('click', async () => {
    try {
        await signOut(auth);
        showMessage('You are signed out.');
    } catch (error) {
        showMessage(authErrorMessage(error), true);
    }
});

// ========================================
// SAVE OR UPDATE PROPERTY
// ========================================

$('#propertyForm').addEventListener('submit', async (event) => {
    event.preventDefault();

    const error = $('#propertyError');
    const saveButton = $('#savePropertyButton');

    error.hidden = true;

    if (!currentUser || !auth.currentUser) {
        error.textContent = 'Sign in before publishing a listing.';
        error.hidden = false;
        return;
    }

    saveButton.disabled = true;

    const originalButtonText = saveButton.textContent;

    try {
        const title = $('#propertyTitle').value.trim();
        const location = $('#propertyLocation').value.trim();
        const price = Number($('#propertyPrice').value);
        const bedrooms = Number($('#propertyBedrooms').value);
        const description = $('#propertyDescription').value.trim();
        const ownerPhone = $('#propertyPhone').value.trim();

        if (
            title.length < 3 ||
            location.length < 2 ||
            description.length < 10 ||
            !Number.isFinite(price) ||
            price <= 0 ||
            !Number.isInteger(bedrooms) ||
            bedrooms < 1 ||
            bedrooms > 20
        ) {
            throw new Error('Please enter valid property information.');
        }

        const selectedFiles = Array.from($('#propertyImages').files || []);

        if (selectedFiles.length > MAX_IMAGES) {
            throw new Error(`You can upload up to ${MAX_IMAGES} photos.`);
        }

        for (const file of selectedFiles) {
            if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
                throw new Error('Only JPG, PNG and WebP photos are allowed.');
            }

            if (file.size > MAX_IMAGE_SIZE) {
                throw new Error('Each photo must be 5 MB or smaller.');
            }
        }

        const existingListing = editListingId
            ? listings.find((item) => item.id === editListingId)
            : null;

        if (editListingId && (
            !existingListing ||
            existingListing.data.ownerId !== auth.currentUser.uid
        )) {
            throw new Error('You can only edit your own listings.');
        }

        let images = existingListing?.data.images || [];

        if (selectedFiles.length) {
            saveButton.textContent = 'Uploading photos…';

            const uploaded = await uploadPropertyImages(
                selectedFiles,
                auth.currentUser.uid
            );

            images = [...images, ...uploaded].slice(0, MAX_IMAGES);
        }

        const data = {
            title,
            location,
            price,
            bedrooms,
            description,
            ownerId: auth.currentUser.uid,
            ownerName: auth.currentUser.displayName || currentUser.name,
            contactEmail: auth.currentUser.email || '',
            ownerPhone,
            images,
            updatedAt: serverTimestamp(),
        };

        if (editListingId) {
            await updateDoc(doc(db, 'properties', editListingId), data);

            existingListing.data = {
                ...existingListing.data,
                ...data,
            };

            showMessage('Your property was updated successfully.');

        } else {
            data.createdAt = serverTimestamp();

            const documentRef = await addDoc(
                collection(db, 'properties'),
                data
            );

            listings.unshift({
                id: documentRef.id,
                data: { ...data },
            });

            showMessage('Your property was published successfully.');
        }

        renderListings();
        renderDashboard();
        renderRecentListings();
        updatePublicStats();

        propertyModal.hide();
        $('#propertyForm').reset();
        $('#imagePreview').replaceChildren();

        editListingId = null;

    } catch (cause) {
        console.error('Property save error:', cause);

        error.textContent =
            cause.message || 'Could not save your property.';

        error.hidden = false;

    } finally {
        saveButton.disabled = false;
        saveButton.textContent = originalButtonText;
    }
});

// ========================================
// PROPERTY MODAL RESET
// ========================================

$('#propertyModal').addEventListener('hidden.bs.modal', () => {
    editListingId = null;

    $('#propertyForm').reset();
    $('#propertyModalTitle').textContent = 'List a property';
    $('#savePropertyButton').textContent = 'Publish property';
    $('#propertyError').hidden = true;
    $('#imagePreview').replaceChildren();
});

// ========================================
// AUTH MODAL RESET
// ========================================

$('#authModal').addEventListener('hidden.bs.modal', () => {
    $('#authForm').reset();
    $('#authError').hidden = true;
    $('#authError').classList.remove('form-success');
    $('#authError').classList.add('form-error');
    setAuthMode('login');
});

// ========================================
// SEARCH EVENT LISTENERS
// ========================================

['locationSearch', 'priceFilter'].forEach((id) => {
    $(`#${id}`).addEventListener('input', () => {
        currentPage = 1;
        renderListings();
    });
});

['bedroomFilter', 'sortFilter'].forEach((id) => {
    $(`#${id}`).addEventListener('change', () => {
        currentPage = 1;
        renderListings();
    });
});

$('#clearFilters').addEventListener('click', () => {
    $('#locationSearch').value = '';
    $('#priceFilter').value = '';
    $('#bedroomFilter').value = '';
    $('#sortFilter').value = 'newest';

    currentPage = 1;
    renderListings();
});

// ========================================
// PAGINATION
// ========================================

$('#previousPage').addEventListener('click', () => {
    if (currentPage > 1) {
        currentPage--;
        renderListings();
        $('#properties').scrollIntoView({ behavior: 'smooth' });
    }
});

$('#nextPage').addEventListener('click', () => {
    const totalPages = Math.ceil(getFilteredListings().length / PAGE_SIZE);

    if (currentPage < totalPages) {
        currentPage++;
        renderListings();
        $('#properties').scrollIntoView({ behavior: 'smooth' });
    }
});

// ========================================
// FAVOURITES VIEW
// ========================================

$('#favoritesButton').addEventListener('click', () => {
    showingFavorites = true;
    currentPage = 1;

    $('#properties').scrollIntoView({ behavior: 'smooth' });
    renderListings();
});

$('#showAllListings').addEventListener('click', () => {
    showingFavorites = false;
    currentPage = 1;
    renderListings();
});

// ========================================
// ADD PROPERTY BUTTONS
// ========================================

$('#addPropertyButton').addEventListener('click', openAddForm);

document.querySelectorAll('[data-open-property]').forEach((button) => {
    button.addEventListener('click', openAddForm);
});

// ========================================
// OGBOMOSO WEATHER
// ========================================

const weatherCodes = {
    0: 'clear',
    1: 'mostly clear',
    2: 'partly cloudy',
    3: 'cloudy',
    45: 'foggy',
    48: 'foggy',
    51: 'light drizzle',
    53: 'drizzle',
    55: 'heavy drizzle',
    61: 'light rain',
    63: 'rain',
    65: 'heavy rain',
    71: 'light snow',
    73: 'snow',
    75: 'heavy snow',
    80: 'rain showers',
    81: 'rain showers',
    82: 'heavy rain showers',
    95: 'thunderstorms',
    96: 'thunderstorms with hail',
    99: 'thunderstorms with hail',
};

async function loadOgbomosoWeather() {
    const status = $('#weatherStatus');

    try {
        const endpoint =
            'https://api.open-meteo.com/v1/forecast?latitude=8.1333&longitude=4.2436&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=Africa%2FLagos';

        const response = await fetch(endpoint);

        if (!response.ok) {
            throw new Error('Weather service unavailable');
        }

        const result = await response.json();
        const current = result.current;

        const condition =
            weatherCodes[current.weather_code] || 'current conditions';

        status.textContent =
            `Ogbomoso now: ${Math.round(current.temperature_2m)}°C, ${condition} · humidity ${current.relative_humidity_2m}% · wind ${Math.round(current.wind_speed_10m)} km/h`;

    } catch {
        status.textContent =
            'Current Ogbomoso weather is temporarily unavailable.';
    }
}

// ========================================
// FIREBASE AUTHENTICATION STATE
// ========================================

onAuthStateChanged(auth, async (user) => {
    currentUser = user ? toCampusUser(user) : null;

    updateAuthUI();
    await loadListings();
});

// ========================================
// START APPLICATION
// ========================================

getday();
updateFavoriteCount();
loadOgbomosoWeather();
