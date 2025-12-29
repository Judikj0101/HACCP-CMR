const SUPABASE_URL = 'https://kzzscdymubqabsgogqba.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt6enNjZHltdWJxYWJzZ29ncWJhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjQ0MzI3NTIsImV4cCI6MjA4MDAwODc1Mn0._GQdjZHUeG7CYAsvaqOrKN0TvSFRBYIBxvmad5Vl6Pg';
const TEAM_ID = 'verifico_auditor';

let supabase = null;
let supabaseEnabled = false;

if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    supabaseEnabled = true;
    updateSyncStatus('synced');
} else {
    updateSyncStatus('error');
}

let draggedType = null;
let draggedElement = null;
let currentEditingTemplate = null;
let currentEditingGroup = null;
let groupCounter = 0;
let blockCounter = 0;
let currentEditingBlock = null;
let currentDocumentId = null;
let documents = {};
let blockToMove = null;
let clients = {};
let selectedClient = null;
let templates = {};
let editingClientId = null;

// *** AUTHENTICATION BYPASS - TEMPORARY ***
// Mock user with admin privileges to bypass all permission checks
let currentUser = {
    id: 'temp-admin-user',
    email: 'admin@temp.local',
    role: 'admin',
    name: 'Admin (Temp)'
};

let blockEditorQuill = null; // Global Quill instance
let users = {}; // Keep for compatibility with existing functions, but will be empty.

const groups = {
    'group-0': {
        name: 'Default Blocks',
        blocks: {
            'heading1': { name: 'Heading 1', content: '<h1>Heading 1</h1>' },
            'heading2': { name: 'Heading 2', content: '<h2>Heading 2</h2>' },
            'heading3': { name: 'Heading 3', content: '<h3>Heading 3</h3>' },
            'paragraph': { name: 'Paragraph', content: '<p>Write your paragraph here...</p>' },
            'bullet-list': { name: 'Bullet List', content: '<ul><li>Item 1</li><li>Item 2</li><li>Item 3</li></ul>' },
            'numbered-list': { name: 'Numbered List', content: '<ol><li>Item 1</li><li>Item 2</li><li>Item 3</li></ol>' },
            'image': { name: 'Image', content: '<div class="image-upload-area" onclick="uploadImage(this)">Click to upload image</div>' }
        }
    }
};

function updateSyncStatus(status) {
    const indicator = document.getElementById('syncIndicator');
    const statusText = document.getElementById('syncStatusText');
    const teamBadge = document.querySelector('.team-badge');
    
    indicator.className = 'sync-indicator';
    
    if (status === 'syncing') {
        indicator.classList.add('syncing');
        statusText.textContent = 'Syncing...';
    } else if (status === 'synced') {
        statusText.textContent = 'Synced';
        teamBadge.textContent = TEAM_ID;
    } else if (status === 'error') {
        indicator.classList.add('error');
        statusText.textContent = 'Offline Mode';
        teamBadge.textContent = 'Local Only';
    }
}

async function saveToSupabase(key, data) {
    if (!supabaseEnabled) return false;
    try {
        updateSyncStatus('syncing');
        const { error } = await supabase.from('team_documentation').upsert({
            key: key, team_id: TEAM_ID, value: data, updated_at: new Date().toISOString()
        }, { onConflict: 'key,team_id' });
        if (error) throw error;
        updateSyncStatus('synced');
        return true;
    } catch (error) {
        console.error('Supabase save error:', error);
        updateSyncStatus('error');
        return false;
    }
}

async function getFromSupabase(key) {
    if (!supabaseEnabled) return null;
    try {
        const { data, error } = await supabase.from('team_documentation').select('value').eq('key', key).eq('team_id', TEAM_ID).single();
        if (error) throw error;
        return data ? data.value : null;
    } catch (error) {
        return null;
    }
}

async function getAllDocuments() {
    if (!supabaseEnabled) return [];
    try {
        const { data, error } = await supabase.from('team_documentation').select('key, value, updated_at').eq('team_id', TEAM_ID).like('key', 'document_%').order('updated_at', { ascending: false });
        if (error) throw error;
        return data || [];
    } catch (error) {
        return [];
    }
}

async function saveToStorage(key, data) {
    try {
        if (supabaseEnabled) {
            await saveToSupabase(key, data);
        }
        localStorage.setItem(`${TEAM_ID}_${key}`, JSON.stringify(data));
    } catch (error) {
        localStorage.setItem(`${TEAM_ID}_${key}`, JSON.stringify(data));
    }
}

async function getFromStorage(key) {
    try {
        if (supabaseEnabled) {
            const data = await getFromSupabase(key);
            if (data) return data;
        }
        const localData = localStorage.getItem(`${TEAM_ID}_${key}`);
        return localData ? JSON.parse(localData) : null;
    } catch (error) {
        const localData = localStorage.getItem(`${TEAM_ID}_${key}`);
        return localData ? JSON.parse(localData) : null;
    }
}

function switchTab(tabName) {
    document.querySelectorAll('.sidebar-tab').forEach(tab => tab.classList.remove('active'));
    document.getElementById(`tab-${tabName}`).classList.add('active');
    document.querySelectorAll('.sidebar-content').forEach(content => content.classList.remove('active'));
    document.getElementById(`content-${tabName}`).classList.add('active');
    
    if (tabName === 'documents') {
        loadDocumentsList();
    } else if (tabName === 'templates') {
        loadTemplatesList();
    } else if (tabName === 'clients') {
        loadClientsList();
    }
}

async function createNewDocument() {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can create new documents.');
    //     return;
    // }
    const docId = 'doc_' + Date.now();
    const newDoc = {
        id: docId, name: `Document ${Object.keys(documents).length + 1}`,
        content: [], created: new Date().toISOString(), updated: new Date().toISOString(), client: null
    };
    documents[docId] = newDoc;
    await saveDocument(docId);
    await loadDocument(docId);
    loadDocumentsList();
}

async function saveCurrentDocument() {
    if (!currentDocumentId) return;
    const doc = documents[currentDocumentId];
    if (!doc) return;
    
    const blocks = [];
    document.querySelectorAll('.doc-block').forEach(block => {
        blocks.push(block.querySelector('.block-content').innerHTML);
    });
    doc.content = blocks;
    doc.updated = new Date().toISOString();
    
    // Update title
    doc.name = document.getElementById('documentTitle').value.trim() || 'Untitled Document';
    
    await saveToStorage(`document_${currentDocumentId}`, doc);
    loadDocumentsList(); // Refresh list to show updated title/date
}

async function loadDocument(docId) {
    if (currentDocumentId && documents[currentDocumentId]) {
        await saveCurrentDocument();
    }
    currentDocumentId = docId;
    const doc = documents[docId];
    if (!doc) return;

    // Update document title in header
    document.getElementById('documentTitle').value = doc.name;
    
    // Update client select
    const clientSelect = document.getElementById('clientSelect');
    clientSelect.value = doc.client || '';
    
    // Render blocks
    const docElement = document.getElementById('document');
    docElement.innerHTML = '';
    doc.content.forEach(contentHtml => {
        const block = document.createElement('div');
        block.className = 'doc-block';
        block.innerHTML = `
            <div class="block-handle">::</div>
            <div class="block-controls">
                <button onclick="removeBlock(this)">Delete</button>
            </div>
            <div class="block-content" contenteditable="true">${contentHtml}</div>
        `;
        docElement.appendChild(block);
        
        // Re-attach event listeners for image upload areas
        const uploadAreas = block.querySelectorAll('.image-upload-area');
        uploadAreas.forEach(area => area.contentEditable = false);
        
        // Old drag-and-drop event listeners are removed, SortableJS will handle it.
    });
    
    triggerAutoSave();
}

function addBlockToDocument(groupId, blockId) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can add blocks.');
    //     return;
    // }
    const block = groups[groupId].blocks[blockId];
    if (!block) return;
    
    const docBlock = document.createElement('div');
    docBlock.className = 'doc-block';
    docBlock.innerHTML = `
        <div class="block-handle">::</div>
        <div class="block-controls">
            <button onclick="removeBlock(this)">Delete</button>
        </div>
        <div class="block-content" contenteditable="true">${block.content}</div>
    `;
    
    document.getElementById('document').appendChild(docBlock);
    
    // Handle image upload areas
    const uploadAreas = docBlock.querySelectorAll('.image-upload-area');
    uploadAreas.forEach(area => area.contentEditable = false);
    
    // Old drag-and-drop event listeners are removed, SortableJS will handle it.
    
    triggerAutoSave();
}

function removeBlock(button) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can delete blocks.');
    //     return;
    // }
    button.closest('.doc-block').remove();
    triggerAutoSave();
}

function uploadImage(area) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can upload images.');
    //     return;
    // }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        
        const reader = new FileReader();
        reader.onload = (event) => {
            area.innerHTML = `<img src="${event.target.result}" style="max-width: 100%; height: auto;">`;
            triggerAutoSave();
        };
        reader.readAsDataURL(file);
    };
    input.click();
}

async function deleteDocument(docId) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can delete documents.');
    //     return;
    // }
    if (!confirm('Are you sure you want to delete this document?')) return;
    
    delete documents[docId];
    localStorage.removeItem(`${TEAM_ID}_document_${docId}`);
    
    if (currentDocumentId === docId) {
        currentDocumentId = null;
        document.getElementById('document').innerHTML = '';
        document.getElementById('documentTitle').value = '';
    }
    
    loadDocumentsList();
}

async function exportDocument() {
    if (!currentDocumentId) return;
    
    const doc = documents[currentDocumentId];
    if (!doc) return;
    
    const docElement = document.getElementById('document');
    
    const opt = {
        margin: 10,
        filename: `${doc.name || 'document'}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2 },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    };
    
    html2pdf().set(opt).from(docElement).save();
}

async function saveDocument(docId) {
    const doc = documents[docId];
    if (!doc) return;
    await saveToStorage(`document_${docId}`, doc);
}

async function loadDocumentsList() {
    const list = document.getElementById('documentsList');
    const emptyState = document.getElementById('documentsEmptyState');
    list.innerHTML = '';
    
    await loadAllDocuments();
    
    if (Object.keys(documents).length === 0) {
        emptyState.style.display = 'block';
        return;
    }
    
    emptyState.style.display = 'none';
    
    const sortedDocs = Object.values(documents).sort((a, b) => new Date(b.updated) - new Date(a.updated));
    
    sortedDocs.forEach(doc => {
        const item = document.createElement('div');
        item.className = 'list-item';
        const clientName = doc.client && clients[doc.client] ? clients[doc.client].name : 'No Client';
        const date = new Date(doc.updated).toLocaleDateString();
        
        item.innerHTML = `
            <div>
                <div>${doc.name}</div>
                <small>${clientName} • ${date}</small>
            </div>
            <div class="list-item-actions">
                <button onclick="loadDocument('${doc.id}')">Open</button>
                <button onclick="deleteDocument('${doc.id}')">Delete</button>
            </div>
        `;
        list.appendChild(item);
    });
}

async function loadAllDocuments() {
    documents = {};
    const keys = Object.keys(localStorage).filter(key => key.startsWith(`${TEAM_ID}_document_`));
    
    for (const key of keys) {
        const doc = JSON.parse(localStorage.getItem(key));
        documents[doc.id] = doc;
    }
    
    if (supabaseEnabled) {
        const supabaseDocs = await getAllDocuments();
        supabaseDocs.forEach(item => {
            const docId = item.key.replace('document_', '');
            if (!documents[docId] || new Date(item.updated_at) > new Date(documents[docId].updated)) {
                documents[docId] = item.value;
                localStorage.setItem(`${TEAM_ID}_${item.key}`, JSON.stringify(item.value));
            }
        });
    }
}

function renderGroups() {
    const container = document.getElementById('blocksContent');
    container.innerHTML = '';
    
    Object.keys(groups).forEach(groupId => {
        const group = groups[groupId];
        const groupElement = document.createElement('div');
        groupElement.className = 'block-group';
        groupElement.innerHTML = `
            <div class="block-group-header">
                <span>${group.name}</span>
                <div>
                    <button onclick="editGroup('${groupId}')">Edit</button>
                    ${groupId !== 'group-0' ? `<button onclick="deleteGroup('${groupId}')">Delete</button>` : ''}
                </div>
            </div>
            <div class="blocks-list" id="blocks-${groupId}"></div>
        `;
        container.appendChild(groupElement);
        
        const blocksList = groupElement.querySelector(`#blocks-${groupId}`);
        Object.keys(group.blocks).forEach(blockId => {
            const block = group.blocks[blockId];
            const blockElement = document.createElement('div');
            blockElement.className = 'block-item';
            blockElement.draggable = true;
            blockElement.innerHTML = `
                <span>${block.name}</span>
                <div>
                    <button onclick="editBlock('${groupId}', '${blockId}')">Edit</button>
                    <button onclick="deleteBlock('${groupId}', '${blockId}')">Delete</button>
                </div>
            `;
            
            blockElement.addEventListener('dragstart', (e) => {
                draggedType = 'block';
                e.dataTransfer.setData('groupId', groupId);
                e.dataTransfer.setData('blockId', blockId);
            });
            
            blockElement.addEventListener('click', () => {
                addBlockToDocument(groupId, blockId);
            });
            
            blocksList.appendChild(blockElement);
        });
    });
}

function openAddGroupModal() {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can create groups.');
    //     return;
    // }
    currentEditingGroup = null;
    document.getElementById('groupModalTitle').textContent = 'Add New Group';
    document.getElementById('groupName').value = '';
    document.getElementById('groupModal').classList.add('active');
}

function closeGroupModal() {
    document.getElementById('groupModal').classList.remove('active');
}

function saveGroup() {
    const name = document.getElementById('groupName').value.trim();
    if (!name) {
        alert('Please enter a group name');
        return;
    }
    
    if (currentEditingGroup) {
        groups[currentEditingGroup].name = name;
    } else {
        groupCounter++;
        const groupId = 'group-' + groupCounter;
        groups[groupId] = { name: name, blocks: {} };
    }
    
    renderGroups();
    closeGroupModal();
    saveToStorage('groups', groups);
}

function editGroup(groupId) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can edit groups.');
    //     return;
    // }
    currentEditingGroup = groupId;
    document.getElementById('groupModalTitle').textContent = 'Edit Group';
    document.getElementById('groupName').value = groups[groupId].name;
    document.getElementById('groupModal').classList.add('active');
}

function deleteGroup(groupId) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can delete groups.');
    //     return;
    // }
    if (!confirm('Are you sure you want to delete this group and all its blocks?')) return;
    delete groups[groupId];
    renderGroups();
    saveToStorage('groups', groups);
}

function openAddBlockModal(groupId = null) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can create blocks.');
    //     return;
    // }
    currentEditingBlock = null;
    currentEditingGroup = groupId || Object.keys(groups)[0];
    
    document.getElementById('blockModalTitle').textContent = 'Add New Block';
    document.getElementById('blockName').value = '';
    document.getElementById('blockGroupSelect').value = currentEditingGroup;
    
    const groupSelect = document.getElementById('blockGroupSelect');
    groupSelect.innerHTML = '';
    Object.keys(groups).forEach(gId => {
        const option = document.createElement('option');
        option.value = gId;
        option.textContent = groups[gId].name;
        if (gId === currentEditingGroup) option.selected = true;
        groupSelect.appendChild(option);
    });
    
    if (!blockEditorQuill) {
        blockEditorQuill = new Quill('#blockContentEditor', {
            theme: 'snow',
            modules: {
                toolbar: [
                    [{ 'header': [1, 2, 3, false] }],
                    ['bold', 'italic', 'underline'],
                    [{ 'list': 'ordered'}, { 'list': 'bullet' }],
                    ['link', 'image']
                ]
            }
        });
    }
    
    blockEditorQuill.root.innerHTML = '<p>Enter block content...</p>';
    document.getElementById('blockModal').classList.add('active');
}

function closeBlockModal() {
    document.getElementById('blockModal').classList.remove('active');
}

function saveBlock() {
    const name = document.getElementById('blockName').value.trim();
    const groupId = document.getElementById('blockGroupSelect').value;
    const content = blockEditorQuill.root.innerHTML;
    
    if (!name) {
        alert('Please enter a block name');
        return;
    }
    
    if (currentEditingBlock) {
        const { groupId: oldGroupId, blockId } = currentEditingBlock;
        delete groups[oldGroupId].blocks[blockId];
        groups[groupId].blocks[blockId] = { name: name, content: content };
    } else {
        blockCounter++;
        const blockId = 'block-' + blockCounter;
        groups[groupId].blocks[blockId] = { name: name, content: content };
    }
    
    renderGroups();
    closeBlockModal();
    saveToStorage('groups', groups);
}

function editBlock(groupId, blockId) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can edit blocks.');
    //     return;
    // }
    currentEditingBlock = { groupId, blockId };
    const block = groups[groupId].blocks[blockId];
    
    document.getElementById('blockModalTitle').textContent = 'Edit Block';
    document.getElementById('blockName').value = block.name;
    document.getElementById('blockGroupSelect').value = groupId;
    
    const groupSelect = document.getElementById('blockGroupSelect');
    groupSelect.innerHTML = '';
    Object.keys(groups).forEach(gId => {
        const option = document.createElement('option');
        option.value = gId;
        option.textContent = groups[gId].name;
        if (gId === groupId) option.selected = true;
        groupSelect.appendChild(option);
    });
    
    if (!blockEditorQuill) {
        blockEditorQuill = new Quill('#blockContentEditor', {
            theme: 'snow',
            modules: {
                toolbar: [
                    [{ 'header': [1, 2, 3, false] }],
                    ['bold', 'italic', 'underline'],
                    [{ 'list': 'ordered'}, { 'list': 'bullet' }],
                    ['link', 'image']
                ]
            }
        });
    }
    
    blockEditorQuill.root.innerHTML = block.content;
    document.getElementById('blockModal').classList.add('active');
}

function deleteBlock(groupId, blockId) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can delete blocks.');
    //     return;
    // }
    if (!confirm('Are you sure you want to delete this block?')) return;
    delete groups[groupId].blocks[blockId];
    renderGroups();
    saveToStorage('groups', groups);
}

async function loadTemplatesList() {
    const list = document.getElementById('templatesList');
    const emptyState = document.getElementById('templatesEmptyState');
    list.innerHTML = '';
    
    templates = await getFromStorage('templates') || {};
    
    if (Object.keys(templates).length === 0) {
        emptyState.style.display = 'block';
        return;
    }
    
    emptyState.style.display = 'none';
    
    Object.keys(templates).forEach(templateId => {
        const template = templates[templateId];
        const item = document.createElement('div');
        item.className = 'list-item';
        
        item.innerHTML = `
            <div>
                <div>${template.name}</div>
                <small>Created: ${new Date(template.created).toLocaleDateString()}</small>
            </div>
            <div class="list-item-actions">
                <button onclick="useTemplate('${templateId}')">Use</button>
                <button onclick="deleteTemplate('${templateId}')">Delete</button>
            </div>
        `;
        list.appendChild(item);
    });
}

async function saveCurrentAsTemplate() {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can save templates.');
    //     return;
    // }
    if (!currentDocumentId) {
        alert('Please create or open a document first');
        return;
    }
    
    const name = prompt('Enter template name:');
    if (!name) return;
    
    const doc = documents[currentDocumentId];
    const templateId = 'template_' + Date.now();
    
    templates[templateId] = {
        id: templateId,
        name: name,
        content: [...doc.content],
        created: new Date().toISOString()
    };
    
    await saveToStorage('templates', templates);
    loadTemplatesList();
    switchTab('templates');
}

async function useTemplate(templateId) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can use templates.');
    //     return;
    // }
    const template = templates[templateId];
    if (!template) return;
    
    const docId = 'doc_' + Date.now();
    const newDoc = {
        id: docId,
        name: template.name + ' (Copy)',
        content: [...template.content],
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
        client: null
    };
    
    documents[docId] = newDoc;
    await saveDocument(docId);
    await loadDocument(docId);
    loadDocumentsList();
    switchTab('documents');
}

async function deleteTemplate(templateId) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can delete templates.');
    //     return;
    // }
    if (!confirm('Are you sure you want to delete this template?')) return;
    delete templates[templateId];
    await saveToStorage('templates', templates);
    loadTemplatesList();
}

async function loadClientsList() {
    const list = document.getElementById('clientsList');
    const emptyState = document.getElementById('clientsEmptyState');
    list.innerHTML = '';
    
    clients = await getFromStorage('clients') || {};
    
    if (Object.keys(clients).length === 0) {
        emptyState.style.display = 'block';
        return;
    }
    
    emptyState.style.display = 'none';
    
    Object.keys(clients).forEach(clientId => {
        const client = clients[clientId];
        const item = document.createElement('div');
        item.className = 'list-item';
        
        item.innerHTML = `
            <div>
                <div>${client.name}</div>
                <small>${client.contact || 'No contact info'}</small>
            </div>
            <div class="list-item-actions">
                <button onclick="editClient('${clientId}')">Edit</button>
                <button onclick="deleteClient('${clientId}')">Delete</button>
            </div>
        `;
        list.appendChild(item);
    });
    
    updateClientSelects();
}

function updateClientSelects() {
    const selects = document.querySelectorAll('.client-select');
    selects.forEach(select => {
        const currentValue = select.value;
        select.innerHTML = '<option value="">No Client</option>';
        Object.keys(clients).forEach(clientId => {
            const option = document.createElement('option');
            option.value = clientId;
            option.textContent = clients[clientId].name;
            select.appendChild(option);
        });
        select.value = currentValue;
    });
}

function openAddClientModal() {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can add clients.');
    //     return;
    // }
    editingClientId = null;
    document.getElementById('clientModalTitle').textContent = 'Add New Client';
    document.getElementById('clientName').value = '';
    document.getElementById('clientContact').value = '';
    document.getElementById('clientModal').classList.add('active');
}

function editClient(clientId) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can edit clients.');
    //     return;
    // }
    editingClientId = clientId;
    const client = clients[clientId];
    document.getElementById('clientModalTitle').textContent = 'Edit Client';
    document.getElementById('clientName').value = client.name;
    document.getElementById('clientContact').value = client.contact || '';
    document.getElementById('clientModal').classList.add('active');
}

function closeClientModal() {
    document.getElementById('clientModal').classList.remove('active');
}

async function saveClient() {
    const name = document.getElementById('clientName').value.trim();
    const contact = document.getElementById('clientContact').value.trim();
    
    if (!name) {
        alert('Please enter a client name');
        return;
    }
    
    if (editingClientId) {
        clients[editingClientId].name = name;
        clients[editingClientId].contact = contact;
    } else {
        const clientId = 'client_' + Date.now();
        clients[clientId] = { id: clientId, name: name, contact: contact };
    }
    
    await saveToStorage('clients', clients);
    loadClientsList();
    closeClientModal();
}

async function deleteClient(clientId) {
    // *** PERMISSION CHECK BYPASSED ***
    // if (!canEdit()) {
    //     alert('Access Denied: Only Editor and Admin roles can delete clients.');
    //     return;
    // }
    if (!confirm('Are you sure you want to delete this client?')) return;
    delete clients[clientId];
    await saveToStorage('clients', clients);
    loadClientsList();
}

async function updateDocumentClient() {
    if (!currentDocumentId) return;
    const doc = documents[currentDocumentId];
    if (!doc) return;
    
    doc.client = document.getElementById('clientSelect').value;
    await saveDocument(currentDocumentId);
}

let autoSaveTimeout = null;
function triggerAutoSave() {
    clearTimeout(autoSaveTimeout);
    autoSaveTimeout = setTimeout(() => {
        saveCurrentDocument();
    }, 1000);
}

async function autoLoad() {
    const savedGroups = await getFromStorage('groups');
    if (savedGroups) {
        Object.assign(groups, savedGroups);
        const maxGroupCounter = Math.max(0, ...Object.keys(groups)
            .filter(k => k.startsWith('group-'))
            .map(k => parseInt(k.split('-')[1])));
        groupCounter = maxGroupCounter;
        
        let maxBlockCounter = 0;
        Object.values(groups).forEach(group => {
            const groupMax = Math.max(0, ...Object.keys(group.blocks)
                .filter(k => k.startsWith('block-'))
                .map(k => parseInt(k.split('-')[1])));
            maxBlockCounter = Math.max(maxBlockCounter, groupMax);
        });
        blockCounter = maxBlockCounter;
        
        renderGroups();
    }
    
    await loadAllDocuments();
    clients = await getFromStorage('clients') || {};
    templates = await getFromStorage('templates') || {};
    
    updateClientSelects();
}

// *** LOGIN FUNCTIONS DISABLED ***
/*
async function login() {
    const email = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value.trim();
    const errorMsg = document.getElementById('loginError');

    if (!email || !password) {
        errorMsg.textContent = 'Please enter email and password';
        return;
    }

    if (!supabaseEnabled) {
        errorMsg.textContent = 'Authentication is not available (Supabase offline)';
        return;
    }

    try {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        
        // handleAuthChange will be triggered by onAuthStateChange listener
    } catch (error) {
        console.error('Login error:', error);
        errorMsg.textContent = error.message || 'Login failed';
    }
}

async function logout() {
    if (!supabaseEnabled) return;
    try {
        const { error } = await supabase.auth.signOut();
        if (error) throw error;
        // handleAuthChange will be triggered by onAuthStateChange listener
    } catch (error) {
        console.error('Logout error:', error);
        alert('Logout failed: ' + error.message);
    }
}

async function fetchUserRoleAndName(user) {
    if (!user) {
        return null;
    }
    
    try {
        const { data, error } = await supabase
            .from('profiles')
            .select('name, role')
            .eq('id', user.id)
            .single();

        if (error && error.code !== 'PGRST116') throw error; // PGRST116 is 'No rows found'

        // If no profile found, use default viewer role and email as name
        const role = data?.role || 'viewer';
        const name = data?.name || user.email.split('@')[0];

        return {
            id: user.id,
            email: user.email,
            role: role,
            name: name
        };
    } catch (error) {
        console.error('Error fetching user profile:', error);
        // Return a safe default on error
        return { id: user.id, email: user.email, role: 'viewer', name: user.email.split('@')[0] };
    }
}

async function handleAuthChange(session, user) {
    if (session && user) {
        // Fetch user-specific data (role, name)
        currentUser = await fetchUserRoleAndName(user);
        
        document.getElementById('loginScreen').classList.add('hidden');
        document.getElementById('appContainer').classList.remove('hidden');
        updateUIForRole();
        autoLoad();
    } else {
        currentUser = null;
        document.getElementById('appContainer').classList.add('hidden');
        document.getElementById('loginScreen').classList.remove('hidden');
    }
}
*/

// *** PERMISSION CHECK FUNCTIONS - ALWAYS RETURN TRUE ***
function canEdit() {
    return true; // Always allow editing
}

function updateUIForRole() {
    // *** SIMPLIFIED - NO ROLE RESTRICTIONS ***
    const role = 'admin'; // Always show as admin
    const teamInfo = document.querySelector('.team-info');
    
    // Update header with user info
    const userInfoHtml = `
        <div class="user-info">
            <span>${currentUser.name}</span>
            <span class="role-badge ${role}">${role}</span>
        </div>
    `;
    
    // Remove existing user info if present
    const existingUserInfo = teamInfo.querySelector('.user-info');
    if (existingUserInfo) existingUserInfo.remove();
    
    // Insert user info before the sync status
    teamInfo.insertBefore(document.createRange().createContextualFragment(userInfoHtml), teamInfo.firstChild);

    // Enable all elements (no restrictions)
    const canUserEdit = true;
    const isAdmin = true;
    
    // Admin Tab Visibility - Always show
    const adminTab = document.getElementById('tab-admin');
    if (adminTab) {
        adminTab.classList.remove('hidden');
    }
    
    // Enable all document actions
    document.querySelectorAll('.document-actions button').forEach(btn => btn.disabled = false);
    
    // Enable all sidebar buttons
    document.querySelectorAll('.new-document-btn').forEach(btn => btn.disabled = false);
    document.querySelectorAll('.add-group-btn').forEach(btn => btn.disabled = false);
    
    // Make all content editable
    document.querySelectorAll('.doc-block .block-content').forEach(content => content.contentEditable = true);
}

// --- Admin Management Functions (DISABLED) ---

async function loadUserList() {
    // *** DISABLED - Show message instead ***
    const userListContainer = document.getElementById('userList');
    const emptyState = document.getElementById('usersEmptyState');
    if (userListContainer) userListContainer.innerHTML = '';
    if (emptyState) {
        emptyState.style.display = 'block';
        emptyState.querySelector('p').textContent = 'User management is temporarily disabled.';
    }
}

async function updateUserRole(userId, newRole) {
    alert('User management is temporarily disabled.');
}

// --- Initialization ---

window.addEventListener('load', async () => {
    // Initial render of groups (blocks)
    renderGroups();
    
    // *** BYPASS AUTHENTICATION - GO DIRECTLY TO APP ***
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('appContainer').classList.remove('hidden');
    updateUIForRole();
    autoLoad();
    
    /* ORIGINAL AUTH CODE COMMENTED OUT
    if (supabaseEnabled) {
        // Check for an existing session
        const { data: { session, user }, error } = await supabase.auth.getSession();
        
        if (error) {
            console.error('Error getting session:', error);
        }
        
        await handleAuthChange(session, user);

        // Listen for auth state changes (e.g., logout from another tab)
        supabase.auth.onAuthStateChange((event, session) => {
            handleAuthChange(session, session?.user);
        });
    } else {
        // Fallback to showing login screen if Supabase is disabled
        document.getElementById('loginScreen').classList.remove('hidden');
    }
    */
});

// --- SortableJS Initialization for Block Reordering ---
const docElement = document.getElementById('document');
if (docElement && typeof Sortable !== 'undefined') {
    new Sortable(docElement, {
        animation: 150,
        handle: '.block-handle', // Assuming you will add a handle element to doc-block
        draggable: '.doc-block',
        filter: '.drop-zone', // Prevent dragging the drop zone itself
        onEnd: function (evt) {
            // Reordering is done by SortableJS, just trigger a save
            triggerAutoSave();
        }
    });
}

// NOTE: The old custom drag-and-drop logic has been removed.
// You will need to add a small handle element to the .doc-block HTML 
// for a better user experience with SortableJS.
// Example: <div class="block-handle">::</div>
// This is a minimal implementation to replace the core functionality.
