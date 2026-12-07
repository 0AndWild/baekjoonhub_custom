/* global oAuth2 */
/* eslint no-undef: "error" */

let action = false;

const RECOMMEND_SETTING_KEY = 'bjhRecommendSettings';
const RECOMMEND_CACHE_KEY = 'bjhRecommendCache';
const RECOMMEND_REMOTE_SETTINGS_SUFFIX = 'extension/setting.json';
const RECOMMEND_REMOTE_SETTINGS_LEGACY_SUFFIX = 'extension/setting';

function parseBaekjoonHtml(html) {
  // Rebuild only the markup used by recommendation selectors before giving it to Chrome.
  const allowedTags = /^(?:a|div|select|option|optgroup|table|thead|tbody|tfoot|tr|td|th)$/;
  const allowedAttributes = /^(?:id|class|href|name|data-value)$/;
  const safeHtml = String(html).replace(
    /<!--[\s\S]*?(?:-->|$)|<\/?[a-z][\w:-]*(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>|</gi,
    (token) => {
      if (token === '<') return '&lt;';
      const tag = /^<(\/?)([\w:-]+)([\s\S]*)>$/.exec(token);
      const name = tag?.[2].toLowerCase();
      if (!allowedTags.test(name)) return '';
      if (tag[1]) return `</${name}>`;

      let attributes = '';
      const attributePattern = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      for (const [, key, doubleQuoted, singleQuoted, unquoted] of tag[3].matchAll(attributePattern)) {
        const attribute = key.toLowerCase();
        if (!allowedAttributes.test(attribute)) continue;
        const value = (doubleQuoted ?? singleQuoted ?? unquoted ?? '').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        attributes += ` ${attribute}="${value}"`;
      }
      return `<${name}${attributes}>`;
    },
  );
  const template = document.createElement('template');
  template.innerHTML = safeHtml;
  return template.content;
}

const WEEKDAY_ORDER = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY_LABELS = {
  sun: '일요일',
  mon: '월요일',
  tue: '화요일',
  wed: '수요일',
  thu: '목요일',
  fri: '금요일',
  sat: '토요일',
};

const FALLBACK_RECOMMEND_TAG_OPTIONS = [
  '구현',
  '시뮬레이션',
  '자료 구조',
  '문자열',
  '그래프 이론',
  '그래프 탐색',
  '깊이 우선 탐색',
  '너비 우선 탐색',
  '다이나믹 프로그래밍',
  '그리디 알고리즘',
  '정렬',
  '이분 탐색',
  '두 포인터',
  '누적 합',
  '브루트포스 알고리즘',
  '백트래킹',
  '최단 경로',
  '트리',
  '분리 집합',
  '우선순위 큐',
  '해시를 사용한 집합과 맵',
  '수학',
  '비트마스킹',
  '스택',
  '큐',
  '재귀',
];

let recommendTagOptions = [...FALLBACK_RECOMMEND_TAG_OPTIONS];

const DEFAULT_WEEKDAY_TAGS = {
  mon: ['구현', '문자열'],
  tue: ['자료 구조', '해시를 사용한 집합과 맵', '스택', '큐'],
  wed: ['그래프 탐색', '트리', '최단 경로'],
  thu: ['다이나믹 프로그래밍'],
  fri: ['정렬', '이분 탐색', '두 포인터'],
  sat: ['그리디 알고리즘', '우선순위 큐', '누적 합'],
  sun: ['브루트포스 알고리즘', '백트래킹'],
};

const TIER_LABELS = {
  0: 'Unrated',
  1: 'Bronze V',
  2: 'Bronze IV',
  3: 'Bronze III',
  4: 'Bronze II',
  5: 'Bronze I',
  6: 'Silver V',
  7: 'Silver IV',
  8: 'Silver III',
  9: 'Silver II',
  10: 'Silver I',
  11: 'Gold V',
  12: 'Gold IV',
  13: 'Gold III',
  14: 'Gold II',
  15: 'Gold I',
  16: 'Platinum V',
  17: 'Platinum IV',
  18: 'Platinum III',
  19: 'Platinum II',
  20: 'Platinum I',
  21: 'Diamond V',
  22: 'Diamond IV',
  23: 'Diamond III',
  24: 'Diamond II',
  25: 'Diamond I',
  26: 'Ruby V',
  27: 'Ruby IV',
  28: 'Ruby III',
  29: 'Ruby II',
  30: 'Ruby I',
  31: 'Master',
};

const DEFAULT_RECOMMEND_SETTINGS = {
  count: 3,
  minLevel: 7,
  maxLevel: 14,
  excludeNonKorean: true,
  weekdayTags: DEFAULT_WEEKDAY_TAGS,
};

let recommendationInitialized = false;
let recommendationLoading = false;
let settingsActionLoading = false;
let weekdayTagSelections = createDefaultWeekdayTagSelections();
let repoManageInitialized = false;
let repoManageLoading = false;
let currentGithubUsername = '';
let repoListCache = null;
const repoDirOptionsCache = new Map();
const repoDirBrowsePathByRepo = new Map();
const REPO_DIR_NAV_UP = '__NAV_UP__';

$('#authenticate').on('click', () => {
  if (action) {
    oAuth2.begin();
  }
});

initializeRecommendationUI();
initializeRepoManageUI();

chrome.storage.local.get('BaekjoonHub_token', (data) => {
  const token = data.BaekjoonHub_token;
  if (token === null || token === undefined) {
    action = true;
    showAuthMode();
  } else {
    // To validate user, load user object from GitHub.
    const AUTHENTICATION_URL = 'https://api.github.com/user';

    const xhr = new XMLHttpRequest();
    xhr.addEventListener('readystatechange', function () {
      if (xhr.readyState === 4) {
        if (xhr.status === 200) {
          let user = {};
          try {
            user = JSON.parse(xhr.responseText || '{}');
          } catch (error) {
            user = {};
          }
          currentGithubUsername = String(user?.login || '');
          if (currentGithubUsername) {
            chrome.storage.local.set({ BaekjoonHub_username: currentGithubUsername }, () => { });
          }

          /* Show MAIN FEATURES */
          chrome.storage.local.get(['mode_type', 'BaekjoonHub_hook', 'BaekjoonHub_BaseDir'], (data2) => {
            const linkedHook = String(data2?.BaekjoonHub_hook || '');
            const baseDir = String(data2?.BaekjoonHub_BaseDir || '');
            const commitMode = data2 && data2.mode_type === 'commit' && linkedHook.length > 0;
            if (commitMode) {
              showCommitMode();
              initializeRecommendationFeature();
              renderRepoUrl(linkedHook);
              renderRepoDir(baseDir);
            } else {
              showHookMode();
            }
          });
        } else if (xhr.status === 401) {
          // bad oAuth
          // reset token and redirect to authorization process again!
          chrome.storage.local.set({ BaekjoonHub_token: null }, () => {
            console.log('BAD oAuth!!! Redirecting back to oAuth process');
            action = true;
            showAuthMode();
          });
        }
      }
    });
    xhr.open('GET', AUTHENTICATION_URL, true);
    xhr.setRequestHeader('Authorization', `token ${token}`);
    xhr.send();
  }
});

/*
  초기에 활성화 데이터가 존재하는지 확인, 없으면 새로 생성, 있으면 있는 데이터에 맞게 버튼 조정
 */
chrome.storage.local.get('bjhEnable', (data4) => {
  if (data4.bjhEnable === undefined) {
    $('#onffbox').prop('checked', true);
    chrome.storage.local.set({ bjhEnable: $('#onffbox').is(':checked') }, () => { });
  } else {
    $('#onffbox').prop('checked', data4.bjhEnable);
    chrome.storage.local.set({ bjhEnable: $('#onffbox').is(':checked') }, () => { });
  }
});

/*
  활성화 버튼 클릭 시 storage에 활성 여부 데이터를 저장.
 */
$('#onffbox').on('click', () => {
  chrome.storage.local.set({ bjhEnable: $('#onffbox').is(':checked') }, () => { });
});

function showAuthMode() {
  $('#auth_mode').show();
  $('#hook_mode').hide();
  $('#commit_mode').hide();
}

function showHookMode() {
  $('#auth_mode').hide();
  $('#hook_mode').show();
  $('#commit_mode').hide();
  $('#repo_connect_button').text('Repo 연결');
}

function showCommitMode() {
  $('#auth_mode').hide();
  $('#hook_mode').hide();
  $('#commit_mode').show();
  $('#repo_unlink_button').text('Repo 연결 해제');
  $('#github_disconnect_button').text('GitHub 연결 해제');
}

function renderRepoUrl(hook) {
  const fullName = String(hook || '').trim();
  if (!fullName) {
    $('#repo_url').text('연결된 저장소가 없습니다.');
    return;
  }
  $('#repo_url').html(`Your Repo: <a target="blank" style="color: cadetblue !important;" href="https://github.com/${fullName}">${fullName}</a>`);
}

function renderRepoDir(baseDir) {
  const normalized = normalizePathSegment(baseDir);
  const root = normalized ? `${normalized}/baekjoon` : 'baekjoon';
  $('#repo_dir').text(`Connected Dir: /${root}`);
}

function setRepoManageStatus(message) {
  $('#repo_manage_status').text(String(message || ''));
}

function getRepoSetupType() {
  return String($('#repo_setup_type').val() || '');
}

function getSelectedRepoFullName() {
  return String($('#repo_select').val() || '').trim();
}

function getTargetRepoName() {
  const type = getRepoSetupType();
  if (type === 'link') {
    const fullName = getSelectedRepoFullName();
    return fullName.split('/')[1] || '';
  }
  return String($('#repo_name').val() || '').trim();
}

function setRepoManageLoading(loading) {
  repoManageLoading = loading;
  const disableConnect = loading || !getRepoSetupType() || !getTargetRepoName();
  $('#repo_connect_button').prop('disabled', disableConnect);
  $('#repo_unlink_button').prop('disabled', loading);
  $('#github_disconnect_button').prop('disabled', loading);
  $('#repo_setup_type').prop('disabled', loading);
  $('#repo_name').prop('disabled', loading || getRepoSetupType() === 'link');
  $('#repo_select').prop('disabled', loading || getRepoSetupType() !== 'link');
  $('#repo_org_option').prop('disabled', loading);
  $('#repo_base_dir_select').prop('disabled', loading || getRepoSetupType() !== 'link');
}

function updateRepoConnectButtonState() {
  if (repoManageLoading) return;
  const hasType = getRepoSetupType().length > 0;
  const hasName = getTargetRepoName().length > 0;
  $('#repo_connect_button').prop('disabled', !(hasType && hasName));
}

function applyRepoSetupTypeUI(type) {
  const isLink = type === 'link';
  $('#repo_select_row').prop('hidden', !isLink);
  $('#repo_name_row').prop('hidden', isLink);
  const shouldShowBasePicker = isLink && getSelectedRepoFullName().length > 0;
  $('#repo_base_dir_picker_row').prop('hidden', !shouldShowBasePicker);
}

function renderRepoSelectOptions(repos, selectedFullName = '') {
  const select = $('#repo_select');
  select.empty();
  select.append('<option value="">Repository 선택</option>');

  repos.forEach((repo) => {
    const fullName = String(repo.full_name || '').trim();
    if (!fullName) return;
    const label = `${fullName}${repo.private ? ' (private)' : ''}`;
    select.append(`<option value="${escapeHtml(fullName)}">${escapeHtml(label)}</option>`);
  });

  if (selectedFullName) {
    select.val(selectedFullName);
  }
}

function normalizeDirectoryPath(path) {
  return String(path || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\/{2,}/g, '/');
}

function getParentDirectoryPath(path) {
  const normalized = normalizeDirectoryPath(path);
  if (!normalized) return '';
  const segments = normalized.split('/');
  segments.pop();
  return segments.join('/');
}

function getImmediateChildDirectories(allDirs, parentPath) {
  const base = normalizeDirectoryPath(parentPath);
  const basePrefix = base ? `${base}/` : '';
  const children = new Set();

  allDirs.forEach((dirPathRaw) => {
    const dirPath = normalizeDirectoryPath(dirPathRaw);
    if (!dirPath) return;
    if (base && !dirPath.startsWith(basePrefix)) return;
    const rest = base ? dirPath.slice(basePrefix.length) : dirPath;
    if (!rest) return;
    const first = rest.split('/')[0];
    if (!first) return;
    const childPath = base ? `${base}/${first}` : first;
    children.add(childPath);
  });

  return Array.from(children).sort((a, b) => a.localeCompare(b));
}

function renderRepoBaseDirOptions(dirOptions, currentPath = '') {
  const select = $('#repo_base_dir_select');
  const current = normalizeDirectoryPath(currentPath);
  const currentLabel = current ? current : '/ (repo root)';

  $('#repo_base_dir_current').text(`현재 위치: ${currentLabel}`);
  select.empty();

  const children = getImmediateChildDirectories(dirOptions, current);
  select.append('<option value="">하위 디렉토리 선택</option>');
  if (current) {
    select.append(`<option value="${REPO_DIR_NAV_UP}">.. (상위 디렉토리)</option>`);
  }
  children.forEach((childPath) => {
    const name = childPath.split('/').pop() || childPath;
    select.append(`<option value="${escapeHtml(childPath)}">${escapeHtml(name)}</option>`);
  });
  select.val('');
}

async function fetchUserRepositories(token) {
  const repos = [];
  for (let page = 1; page <= 3; page += 1) {
    const url = `https://api.github.com/user/repos?sort=updated&direction=desc&per_page=100&page=${page}`;
    const pageItems = await githubRepoRequest(url, token, 'GET', null, '내 저장소 목록 조회 실패');
    if (!Array.isArray(pageItems) || pageItems.length === 0) break;
    pageItems.forEach((repo) => repos.push(repo));
    if (pageItems.length < 100) break;
  }
  return repos;
}

async function ensureRepoListLoaded(force = false, preferredFullName = '') {
  if (!force && Array.isArray(repoListCache) && repoListCache.length > 0) {
    renderRepoSelectOptions(repoListCache, preferredFullName || getSelectedRepoFullName());
    return repoListCache;
  }

  const auth = await getStorageLocal(['BaekjoonHub_token']);
  const token = auth.BaekjoonHub_token;
  if (!token) return [];

  setRepoManageStatus('내 repository 목록을 불러오는 중...');
  const repos = await fetchUserRepositories(token);
  repoListCache = repos;
  renderRepoSelectOptions(repos, preferredFullName);
  if (repos.length === 0) {
    setRepoManageStatus('불러온 repository가 없습니다.');
  } else {
    setRepoManageStatus('');
  }
  return repos;
}

async function fetchRepoDirectoryOptions(fullName, token) {
  const treeData = await githubRepoRequest(`https://api.github.com/repos/${fullName}/git/trees/HEAD?recursive=1`, token, 'GET', null, 'Repository 디렉토리 트리 조회 실패');
  const tree = Array.isArray(treeData?.tree) ? treeData.tree : [];
  const dirs = new Set();

  tree.forEach((item) => {
    const path = String(item?.path || '');
    if (!path) return;
    if (item?.type === 'tree') {
      dirs.add(path);
    }
    const segments = path.split('/').filter((x) => x.length > 0);
    for (let i = 1; i < segments.length; i += 1) {
      dirs.add(segments.slice(0, i).join('/'));
    }
  });

  return Array.from(dirs).sort((a, b) => {
    const depthA = a.split('/').length;
    const depthB = b.split('/').length;
    if (depthA !== depthB) return depthA - depthB;
    return a.localeCompare(b);
  });
}

async function loadRepoBaseDirOptions(fullName, force = false) {
  const normalized = String(fullName || '').trim();
  if (!normalized) {
    $('#repo_base_dir_picker_row').prop('hidden', true);
    $('#repo_base_dir_current').text('');
    return;
  }

  let dirOptions = repoDirOptionsCache.get(normalized);
  if (!dirOptions || force) {
    const auth = await getStorageLocal(['BaekjoonHub_token']);
    const token = auth.BaekjoonHub_token;
    if (!token) return;
    setRepoManageStatus('선택한 repository의 디렉토리 트리를 불러오는 중...');
    dirOptions = await fetchRepoDirectoryOptions(normalized, token);
    repoDirOptionsCache.set(normalized, dirOptions);
  }

  let browsePath = repoDirBrowsePathByRepo.get(normalized) || '';
  browsePath = normalizeDirectoryPath(browsePath);

  const exists = !browsePath || dirOptions.includes(browsePath);
  const finalPath = exists ? browsePath : '';
  repoDirBrowsePathByRepo.set(normalized, finalPath);
  renderRepoBaseDirOptions(dirOptions, finalPath);
  $('#repo_base_dir_picker_row').prop('hidden', false);
  setRepoManageStatus('');
}

async function initializeRepoManageUI() {
  if (repoManageInitialized) return;
  repoManageInitialized = true;

  const data = await getStorageLocal(['BaekjoonHub_OrgOption', 'BaekjoonHub_BaseDir', 'BaekjoonHub_hook']);
  if (data.BaekjoonHub_OrgOption) {
    $('#repo_org_option').val(String(data.BaekjoonHub_OrgOption));
  }
  const hook = String(data.BaekjoonHub_hook || '');
  if (hook && typeof data.BaekjoonHub_BaseDir === 'string') {
    repoDirBrowsePathByRepo.set(hook, normalizeDirectoryPath(data.BaekjoonHub_BaseDir));
  }
  if (hook && !String($('#repo_name').val() || '').trim()) {
    $('#repo_name').val(hook.split('/')[1] || '');
  }

  $('#repo_setup_type').on('change', async () => {
    const type = getRepoSetupType();
    applyRepoSetupTypeUI(type);
    if (type === 'link') {
      await ensureRepoListLoaded(false, hook);
      const fullName = getSelectedRepoFullName();
      if (fullName) {
        await loadRepoBaseDirOptions(fullName, false);
      }
    } else {
      $('#repo_base_dir_picker_row').prop('hidden', true);
    }
    updateRepoConnectButtonState();
  });

  $('#repo_name').on('input', updateRepoConnectButtonState);

  $('#repo_select').on('change', async () => {
    const fullName = getSelectedRepoFullName();
    if (fullName) {
      await loadRepoBaseDirOptions(fullName, false);
      $('#repo_name').val(fullName.split('/')[1] || '');
    } else {
      $('#repo_base_dir_picker_row').prop('hidden', true);
    }
    updateRepoConnectButtonState();
  });

  $('#repo_base_dir_select').on('change', () => {
    const selected = String($('#repo_base_dir_select').val() || '');
    const fullName = getSelectedRepoFullName();
    if (!fullName) return;
    const dirOptions = repoDirOptionsCache.get(fullName) || [];

    let nextPath = repoDirBrowsePathByRepo.get(fullName) || '';
    if (selected === REPO_DIR_NAV_UP) {
      nextPath = getParentDirectoryPath(nextPath);
    } else if (selected.length > 0) {
      nextPath = normalizeDirectoryPath(selected);
    } else {
      return;
    }

    const exists = !nextPath || dirOptions.includes(nextPath);
    const finalPath = exists ? nextPath : '';
    repoDirBrowsePathByRepo.set(fullName, finalPath);
    renderRepoBaseDirOptions(dirOptions, finalPath);
  });

  $('#repo_connect_button').on('click', async () => {
    if (repoManageLoading) return;
    setRepoManageLoading(true);

    try {
      const type = getRepoSetupType();
      const selectedFullName = getSelectedRepoFullName();
      const repoName = getTargetRepoName();
      const orgOption = String($('#repo_org_option').val() || 'platform');
      const baseDir = type === 'link'
        ? normalizeDirectoryPath(repoDirBrowsePathByRepo.get(selectedFullName) || '')
        : '';

      if (!type) {
        throw new Error('연결 방식을 먼저 선택해주세요.');
      }
      if (!repoName) {
        throw new Error('Repository를 선택하거나 이름을 입력해주세요.');
      }
      if (type === 'link' && !selectedFullName) {
        throw new Error('연결할 Repository를 목록에서 선택해주세요.');
      }

      await setStorageLocal({
        BaekjoonHub_OrgOption: orgOption,
        BaekjoonHub_BaseDir: baseDir,
      });

      const auth = await getStorageLocal(['BaekjoonHub_token']);
      const token = auth.BaekjoonHub_token;
      if (!token) {
        throw new Error('GitHub 인증이 필요합니다. Authenticate를 먼저 진행해주세요.');
      }

      setRepoManageStatus('Repository 연결 처리 중...');
      let repoInfo = null;

      if (type === 'new') {
        repoInfo = await githubRepoRequest('https://api.github.com/user/repos', token, 'POST', {
          name: repoName,
          private: true,
          auto_init: true,
          description: 'This is an auto push repository for Baekjoon Online Judge created with [BaekjoonHub Custom](https://github.com/0AndWild/baekjoonhub_custom).',
        }, '저장소 생성 실패');
      } else {
        repoInfo = await githubRepoRequest(`https://api.github.com/repos/${selectedFullName}`, token, 'GET', null, '저장소 연결 실패');
      }

      const fullName = String(repoInfo?.full_name || '').trim();
      if (!fullName) {
        throw new Error('저장소 정보를 확인하지 못했습니다. 다시 시도해주세요.');
      }
      const repoUrl = String(repoInfo?.html_url || `https://github.com/${fullName}`);
      const stats = {
        version: chrome.runtime.getManifest().version,
        submission: {},
      };

      await setStorageLocal({
        mode_type: 'commit',
        repo: repoUrl,
        BaekjoonHub_hook: fullName,
        stats,
      });

      renderRepoUrl(fullName);
      renderRepoDir(baseDir);
      showCommitMode();
      initializeRecommendationFeature();
      setRepoManageStatus(`연결 완료: ${fullName}`);
    } catch (error) {
      setRepoManageStatus(`Repo 연결 실패: ${error?.message || String(error)}`);
    } finally {
      setRepoManageLoading(false);
      updateRepoConnectButtonState();
    }
  });

  $('#repo_unlink_button').on('click', async () => {
    if (repoManageLoading) return;
    setRepoManageLoading(true);
    try {
      await setStorageLocal({
        mode_type: 'hook',
        BaekjoonHub_hook: null,
        BaekjoonHub_disOption: 'platform',
      });
      renderRepoDir('');
      showHookMode();
      setRepoManageStatus('현재 저장소 연결을 해제했습니다. 새 저장소를 연결해주세요.');
    } finally {
      setRepoManageLoading(false);
      updateRepoConnectButtonState();
    }
  });

  $('#github_disconnect_button').on('click', async () => {
    if (repoManageLoading) return;
    setRepoManageLoading(true);
    try {
      await setStorageLocal({
        BaekjoonHub_token: null,
        BaekjoonHub_username: null,
        mode_type: 'hook',
        BaekjoonHub_hook: null,
        repo: null,
      });
      currentGithubUsername = '';
      repoListCache = null;
      repoDirOptionsCache.clear();
      repoDirBrowsePathByRepo.clear();
      action = true;
      renderRepoUrl('');
      renderRepoDir('');
      showAuthMode();
      setRepoManageStatus('GitHub 연결을 해제했습니다. 다른 계정으로 Authenticate 해주세요.');
    } finally {
      setRepoManageLoading(false);
      updateRepoConnectButtonState();
    }
  });

  if (!getRepoSetupType()) {
    $('#repo_setup_type').val('link');
  }

  const initialType = getRepoSetupType();
  applyRepoSetupTypeUI(initialType);
  if (initialType === 'link') {
    ensureRepoListLoaded(false, hook)
      .then(async () => {
        if (hook) {
          $('#repo_select').val(hook);
          await loadRepoBaseDirOptions(hook, false);
        }
      })
      .catch((error) => {
        setRepoManageStatus(`Repository 목록 조회 실패: ${error?.message || String(error)}`);
      });
  }
  updateRepoConnectButtonState();
}

function initializeRecommendationUI() {
  renderLevelSelectOptions();
  renderWeekdayTagInputs();
  loadRecommendationSettings().then((settings) => {
    applyRecommendationSettingsToUI(settings);
  });
  syncRecommendTagOptionsFromBOJ();
}

function initializeRecommendationFeature() {
  if (recommendationInitialized) return;
  recommendationInitialized = true;

  $('#save_recommend_settings').on('click', async () => {
    if (settingsActionLoading) return;
    setSettingsActionLoading(true);

    try {
      const settings = collectRecommendationSettingsFromUI();
      await saveRecommendationSettings(settings);

      const auth = await getGithubAuthOrThrow();
      const remotePath = await saveRecommendationSettingsToRemote(settings, auth.hook, auth.token);

      setRecommendStatus(`설정을 저장했습니다. (원격: ${remotePath})`);
    } catch (error) {
      setRecommendStatus(`설정 저장 실패: ${error.message || String(error)}`);
    } finally {
      setSettingsActionLoading(false);
    }
  });

  $('#load_recommend_settings').on('click', async () => {
    if (settingsActionLoading) return;
    setSettingsActionLoading(true);

    try {
      const auth = await getGithubAuthOrThrow();
      const remoteLoaded = await loadRecommendationSettingsFromRemote(auth.hook, auth.token);
      if (!remoteLoaded || !remoteLoaded.settings) {
        throw new Error('원격 설정 파일을 찾지 못했습니다. 먼저 현재 환경에서 설정 저장을 1회 진행해주세요.');
      }

      const merged = mergeRecommendationSettings(remoteLoaded.settings);
      applyRecommendationSettingsToUI(merged);
      await saveRecommendationSettings(merged);
      setRecommendStatus(`GitHub 설정을 불러와 적용했습니다. (원격: ${remoteLoaded.path})`);
    } catch (error) {
      setRecommendStatus(`설정 불러오기 실패: ${error.message || String(error)}`);
    } finally {
      setSettingsActionLoading(false);
    }
  });

  $('#reset_recommend_weekday_tags').on('click', () => {
    if (settingsActionLoading) return;
    weekdayTagSelections = createDefaultWeekdayTagSelections();
    WEEKDAY_ORDER.forEach((dayKey) => renderWeekdayTagChips(dayKey));
    setRecommendStatus('요일별 문제 유형을 추천 조합으로 초기화했습니다. 필요하면 설정 저장을 눌러 반영하세요.');
  });

  $('#recommend_button').on('click', () => {
    if (recommendationLoading || settingsActionLoading) return;
    recommendProblems();
  });

  $('#recommend_refresh_button').on('click', () => {
    if (recommendationLoading || settingsActionLoading) return;
    recommendProblems({ forceRefresh: true });
  });

  setRecommendActionButtonMode(false);
  setRecommendStatus('캐시된 추천을 확인하는 중...');
  hydrateRecommendationFromCacheOnOpen();
}

async function recommendProblems(options = {}) {
  const forceRefresh = Boolean(options && options.forceRefresh);
  setRecommendationLoading(true, '추천 생성 중...');
  let currentStep = '초기화';
  let debugCandidateUrls = [];
  let debugCandidateStats = null;

  try {
    currentStep = '로컬 설정 로드';
    const settings = await loadRecommendationSettings();
    applyRecommendationSettingsToUI(settings);

    const dayKey = getTodayDayKey();
    const dayLabel = WEEKDAY_LABELS[dayKey];
    const cacheDate = getDateKey();
    const configHash = hashRecommendationSettings(settings);

    const cacheObj = await getStorageLocal([RECOMMEND_CACHE_KEY]);
    const cache = cacheObj[RECOMMEND_CACHE_KEY];

    if (!forceRefresh && isValidRecommendationCache(cache, cacheDate, dayKey, configHash)) {
      renderRecommendationResult(cache.items);
      setRecommendActionButtonMode(true);
      setRecommendStatus(`${dayLabel} 추천 캐시를 보여주고 있습니다. (${cache.items.length}문제)`);
      return;
    }
    if (forceRefresh) {
      setRecommendStatus('캐시를 무시하고 새 추천을 생성하는 중...');
    }

    currentStep = 'GitHub 인증 확인';
    const auth = await getGithubAuthOrThrow();
    const token = auth.token;
    const hook = auth.hook;

    currentStep = 'GitHub 업로드 문제 조회';
    setRecommendStatus('GitHub 업로드 문제 목록을 조회하는 중...');
    const solvedProblemIds = await fetchSolvedProblemIdsFromGitHub(hook, token);

    currentStep = 'BOJ/solved.ac 태그 목록 조회';
    setRecommendStatus('BOJ 문제 분류 태그를 불러오는 중...');
    const tagMap = await fetchBaekjoonTagMap();

    currentStep = '태그 매칭';
    const requestedTags = normalizeTagArray(settings.weekdayTags[dayKey]);
    if (!requestedTags.length) {
      throw new Error(`${dayLabel}에 설정된 문제 유형이 없습니다. 요일별 추천 설정을 확인해주세요.`);
    }

    const { resolved, unresolved } = resolveRequestedTags(requestedTags, tagMap);
    if (!resolved.length) {
      throw new Error(`${dayLabel}에 설정된 문제 유형을 BOJ 태그에서 찾지 못했습니다.`);
    }

    currentStep = '후보 문제 수집';
    setRecommendStatus('태그별 후보 문제를 수집하는 중...');
    const buildResult = await buildRecommendations(resolved, settings, solvedProblemIds);
    const recommendations = buildResult.items;
    debugCandidateUrls = Array.isArray(buildResult.requestedUrls) ? buildResult.requestedUrls : [];
    debugCandidateStats = buildResult.debugStats || null;

    if (!recommendations.length) {
      throw new Error('조건에 맞는 추천 문제를 찾지 못했습니다. 난이도/유형 조건을 완화해보세요.');
    }

    currentStep = '추천 문제 난이도 보강';
    const tierWarning = await hydrateRecommendationLevels(recommendations);

    const payload = {
      dateKey: cacheDate,
      dayKey,
      configHash,
      createdAt: Date.now(),
      items: recommendations,
    };

    await setStorageLocal({ [RECOMMEND_CACHE_KEY]: payload });
    renderRecommendationResult(recommendations);
    setRecommendActionButtonMode(true);

    const shortageMessage = recommendations.length < settings.count
      ? ` 요청 ${settings.count}개 중 ${recommendations.length}개만 추천되었습니다.`
      : '';
    const noCandidateTagMessage = Array.isArray(buildResult.noCandidateTags) && buildResult.noCandidateTags.length > 0
      ? ` 추천 불가 유형: ${buildResult.noCandidateTags.join(', ')}. 난이도 범위를 더 올리거나 다른 유형을 넣어주세요.`
      : '';
    const unresolvedMessage = unresolved.length
      ? ` (미매칭: ${unresolved.join(', ')})`
      : '';
    setRecommendStatus(
      `${dayLabel} 추천 ${recommendations.length}문제를 생성했습니다.${tierWarning}${shortageMessage}${noCandidateTagMessage}${unresolvedMessage}`
    );
  } catch (error) {
    const rawMessage = error?.message || String(error);
    const urlMessage = formatCandidateUrlDebug(debugCandidateUrls);
    const statsMessage = formatCandidateStatsDebug(debugCandidateStats);
    if (String(rawMessage).includes('Failed to fetch')) {
      setRecommendStatus(`추천 실패: ${currentStep} 단계에서 네트워크/권한 오류(Failed to fetch)가 발생했습니다.${urlMessage}${statsMessage}`);
    } else {
      setRecommendStatus(`추천 실패: ${currentStep} 단계 - ${rawMessage}${urlMessage}${statsMessage}`);
    }
    setRecommendActionButtonMode(false);
    renderRecommendationResult([]);
  } finally {
    setRecommendationLoading(false, '문제 추천 받기');
  }
}

async function hydrateRecommendationFromCacheOnOpen() {
  try {
    const settings = await loadRecommendationSettings();
    const dayKey = getTodayDayKey();
    const dayLabel = WEEKDAY_LABELS[dayKey];
    const cacheDate = getDateKey();
    const configHash = hashRecommendationSettings(settings);
    const cacheObj = await getStorageLocal([RECOMMEND_CACHE_KEY]);
    const cache = cacheObj[RECOMMEND_CACHE_KEY];

    if (isValidRecommendationCache(cache, cacheDate, dayKey, configHash)) {
      renderRecommendationResult(cache.items);
      setRecommendActionButtonMode(true);
      setRecommendStatus(`${dayLabel} 추천 캐시를 바로 표시했습니다. (${cache.items.length}문제)`);
      return;
    }
  } catch (error) {
    console.log('Failed to hydrate recommendation cache', error);
  }

  setRecommendActionButtonMode(false);
  setRecommendStatus('요일별 설정을 확인한 뒤 "문제 추천 받기"를 눌러주세요.');
  renderRecommendationResult([]);
}

function setRecommendationLoading(loading, label) {
  recommendationLoading = loading;
  const button = $('#recommend_button');
  const refreshButton = $('#recommend_refresh_button');
  button.prop('disabled', loading);
  button.text(label);
  refreshButton.prop('disabled', loading);
}

function setRecommendActionButtonMode(hasCachedResult) {
  const showRecommendButton = !hasCachedResult;
  if (showRecommendButton) {
    $('#recommend_button').show();
  } else {
    $('#recommend_button').hide();
  }
  $('#recommend_refresh_button').show();
}

function setSettingsActionLoading(loading) {
  settingsActionLoading = loading;
  $('#save_recommend_settings').prop('disabled', loading);
  $('#load_recommend_settings').prop('disabled', loading);
  $('#reset_recommend_weekday_tags').prop('disabled', loading);
}

function setRecommendStatus(message) {
  $('#recommend_status').text(message || '');
}

function renderRecommendationResult(items) {
  const container = $('#recommend_result');
  container.empty();

  if (!Array.isArray(items) || items.length === 0) {
    container.html('<div class="recommend-meta">표시할 추천 결과가 없습니다.</div>');
    return;
  }

  items.forEach((item, index) => {
    const title = escapeHtml(`${index + 1}. [${item.tierLabel}] ${item.title} (${item.problemId})`);
    const problemUrl = `https://www.acmicpc.net/problem/${item.problemId}`;
    const tagUrl = `https://www.acmicpc.net/problem/tag/${item.tagId}`;
    const solvedUrl = `https://solved.ac/problem/${item.problemId}`;

    const card = `
      <div class="recommend-card">
        <div class="recommend-card-title"><a href="${problemUrl}" target="_blank">${title}</a></div>
        <div class="recommend-meta">유형: <a href="${tagUrl}" target="_blank">${escapeHtml(item.tagName)}</a></div>
        <div class="recommend-meta">난이도: <a href="${solvedUrl}" target="_blank">${escapeHtml(item.tierLabel)}</a></div>
        <div class="recommend-meta"><a href="${problemUrl}" target="_blank">문제 바로가기</a></div>
      </div>
    `;

    container.append(card);
  });
}

function createDefaultWeekdayTagSelections() {
  const data = {};
  WEEKDAY_ORDER.forEach((dayKey) => {
    data[dayKey] = normalizeTagArray(DEFAULT_WEEKDAY_TAGS[dayKey]);
  });
  return data;
}

function renderWeekdayTagInputs() {
  const container = $('#weekday_tag_rows');
  container.empty();

  const optionsHtml = ['<option value="">유형 선택</option>']
    .concat(recommendTagOptions.map((tag) => `<option value="${escapeHtml(tag)}">${escapeHtml(tag)}</option>`))
    .join('');

  WEEKDAY_ORDER.forEach((dayKey) => {
    const label = WEEKDAY_LABELS[dayKey];
    const row = `
      <div class="recommend-setting-row" data-day="${dayKey}">
        <label>${label}</label>
        <div>
          <div class="weekday-tag-editor">
            <select id="weekday_tag_select_${dayKey}" class="ui dropdown compact">${optionsHtml}</select>
            <button class="ui mini button weekday-tag-add-btn" data-day="${dayKey}">추가</button>
          </div>
          <div id="weekday_tag_chip_${dayKey}" class="weekday-tag-chip-list"></div>
        </div>
      </div>
    `;
    container.append(row);
  });

  container.off('click', '.weekday-tag-add-btn');
  container.on('click', '.weekday-tag-add-btn', (event) => {
    const dayKey = String($(event.currentTarget).data('day'));
    const select = $(`#weekday_tag_select_${dayKey}`);
    const selectedTag = String(select.val() || '').trim();
    if (!selectedTag) return;

    const next = normalizeTagArray([...(weekdayTagSelections[dayKey] || []), selectedTag]);
    weekdayTagSelections[dayKey] = next;
    renderWeekdayTagChips(dayKey);
    select.val('');
  });

  container.off('click', '.weekday-tag-chip-remove');
  container.on('click', '.weekday-tag-chip-remove', (event) => {
    const dayKey = String($(event.currentTarget).data('day'));
    const tag = String($(event.currentTarget).data('tag') || '');
    const next = (weekdayTagSelections[dayKey] || []).filter((x) => x !== tag);
    weekdayTagSelections[dayKey] = next;
    renderWeekdayTagChips(dayKey);
  });

  WEEKDAY_ORDER.forEach((dayKey) => renderWeekdayTagChips(dayKey));
}

async function syncRecommendTagOptionsFromBOJ() {
  try {
    const problemsetOptions = await fetchBaekjoonProblemsetTagOptions();
    if (problemsetOptions.length > 0) {
      recommendTagOptions = problemsetOptions;
      renderWeekdayTagInputs();
      return;
    }

    const tagMap = await fetchBaekjoonTagMap();
    const tagOptions = Array.from(new Set(
      (Array.isArray(tagMap?.tagList) ? tagMap.tagList : [])
        .map((tag) => cleanTagName(tag.name))
        .filter((name) => name.length > 0)
    ));

    if (!tagOptions.length) return;
    recommendTagOptions = tagOptions;
    renderWeekdayTagInputs();
  } catch (error) {
    console.log('Failed to sync recommend tag options from BOJ', error?.message || error);
  }
}

async function fetchBaekjoonProblemsetTagOptions() {
  const url = 'https://www.acmicpc.net/problemset';
  let html = '';

  const viaBackground = await fetchTextViaBackground(url);
  if (viaBackground?.ok && typeof viaBackground.text === 'string' && viaBackground.text.length > 0) {
    html = viaBackground.text;
  } else {
    try {
      const res = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });
      if (res.ok) {
        html = await res.text();
      }
    } catch (error) {
      html = '';
    }
  }

  if (!html) return [];
  const doc = parseBaekjoonHtml(html);

  const options = [];
  const seen = new Set();
  const addOption = (value) => {
    const name = cleanTagName(value);
    if (!name || seen.has(name)) return;
    seen.add(name);
    options.push(name);
  };

  const selectOptions = Array.from(doc.querySelectorAll('select[name="po-algo-s"] option'));
  selectOptions.forEach((option) => addOption(option.textContent || ''));

  if (options.length === 0) {
    const dropdownOptions = Array.from(doc.querySelectorAll('.selectize-dropdown-content .option[data-value]'));
    dropdownOptions.forEach((option) => addOption(option.textContent || ''));
  }

  return options;
}

function renderWeekdayTagChips(dayKey) {
  const container = $(`#weekday_tag_chip_${dayKey}`);
  container.empty();

  const tags = normalizeTagArray(weekdayTagSelections[dayKey]);
  if (!tags.length) {
    container.append('<span class="recommend-meta">선택된 유형 없음</span>');
    return;
  }

  tags.forEach((tag) => {
    const chip = `
      <span class="weekday-tag-chip">
        ${escapeHtml(tag)}
        <button class="weekday-tag-chip-remove" data-day="${dayKey}" data-tag="${escapeHtml(tag)}" title="삭제">×</button>
      </span>
    `;
    container.append(chip);
  });
}

function renderLevelSelectOptions() {
  const minSelect = $('#recommend_min_level');
  const maxSelect = $('#recommend_max_level');
  minSelect.empty();
  maxSelect.empty();

  Object.keys(TIER_LABELS)
    .map((x) => Number(x))
    .sort((a, b) => a - b)
    .forEach((level) => {
      const label = `${level}: ${TIER_LABELS[level]}`;
      minSelect.append(`<option value="${level}">${label}</option>`);
      maxSelect.append(`<option value="${level}">${label}</option>`);
    });
}

function applyRecommendationSettingsToUI(settings) {
  $('#recommend_count').val(String(settings.count));
  $('#recommend_min_level').val(String(settings.minLevel));
  $('#recommend_max_level').val(String(settings.maxLevel));
  $('#recommend_exclude_non_korean').prop('checked', Boolean(settings.excludeNonKorean));

  const nextSelections = createDefaultWeekdayTagSelections();
  WEEKDAY_ORDER.forEach((dayKey) => {
    nextSelections[dayKey] = normalizeTagArray(settings.weekdayTags[dayKey]);
  });

  weekdayTagSelections = nextSelections;
  WEEKDAY_ORDER.forEach((dayKey) => renderWeekdayTagChips(dayKey));
}

function collectRecommendationSettingsFromUI() {
  const count = normalizeRecommendCount(Number($('#recommend_count').val()));
  let minLevel = Number($('#recommend_min_level').val());
  let maxLevel = Number($('#recommend_max_level').val());
  const excludeNonKorean = $('#recommend_exclude_non_korean').is(':checked');

  if (Number.isNaN(minLevel)) minLevel = DEFAULT_RECOMMEND_SETTINGS.minLevel;
  if (Number.isNaN(maxLevel)) maxLevel = DEFAULT_RECOMMEND_SETTINGS.maxLevel;
  if (minLevel > maxLevel) {
    const temp = minLevel;
    minLevel = maxLevel;
    maxLevel = temp;
  }

  const weekdayTags = {};
  WEEKDAY_ORDER.forEach((dayKey) => {
    weekdayTags[dayKey] = normalizeTagArray(weekdayTagSelections[dayKey]);
  });

  return mergeRecommendationSettings({
    count,
    minLevel,
    maxLevel,
    excludeNonKorean,
    weekdayTags,
  });
}

function mergeRecommendationSettings(raw) {
  const merged = {
    count: normalizeRecommendCount(Number(raw?.count)),
    minLevel: Number.isInteger(raw?.minLevel) ? raw.minLevel : DEFAULT_RECOMMEND_SETTINGS.minLevel,
    maxLevel: Number.isInteger(raw?.maxLevel) ? raw.maxLevel : DEFAULT_RECOMMEND_SETTINGS.maxLevel,
    excludeNonKorean: typeof raw?.excludeNonKorean === 'boolean'
      ? raw.excludeNonKorean
      : DEFAULT_RECOMMEND_SETTINGS.excludeNonKorean,
    weekdayTags: {},
  };

  if (merged.minLevel > merged.maxLevel) {
    const temp = merged.minLevel;
    merged.minLevel = merged.maxLevel;
    merged.maxLevel = temp;
  }

  WEEKDAY_ORDER.forEach((dayKey) => {
    const hasRawValue = raw?.weekdayTags && Object.prototype.hasOwnProperty.call(raw.weekdayTags, dayKey);
    const source = hasRawValue ? raw.weekdayTags[dayKey] : DEFAULT_WEEKDAY_TAGS[dayKey];
    merged.weekdayTags[dayKey] = normalizeTagArray(source);
  });

  return merged;
}

function normalizeTagArray(value) {
  if (Array.isArray(value)) {
    return Array.from(new Set(value.map((x) => String(x || '').trim()).filter((x) => x.length > 0)));
  }

  if (typeof value === 'string') {
    return Array.from(new Set(value.split(',').map((x) => x.trim()).filter((x) => x.length > 0)));
  }

  return [];
}

function normalizeRecommendCount(value) {
  if (!Number.isInteger(value)) return DEFAULT_RECOMMEND_SETTINGS.count;
  if (value < 1) return 1;
  if (value > 10) return 10;
  return value;
}

async function loadRecommendationSettings() {
  const obj = await getStorageLocal([RECOMMEND_SETTING_KEY]);
  return mergeRecommendationSettings(obj[RECOMMEND_SETTING_KEY] || DEFAULT_RECOMMEND_SETTINGS);
}

async function saveRecommendationSettings(settings) {
  return setStorageLocal({ [RECOMMEND_SETTING_KEY]: settings });
}

async function getGithubAuthOrThrow() {
  const auth = await getStorageLocal(['BaekjoonHub_token', 'BaekjoonHub_hook']);
  const token = auth.BaekjoonHub_token;
  const hook = auth.BaekjoonHub_hook;

  if (!token || !hook) {
    throw new Error('GitHub 저장소 연결이 필요합니다. 먼저 Hook 연결을 확인해주세요.');
  }

  return { token, hook };
}

async function saveRecommendationSettingsToRemote(settings, hook, token) {
  const remotePath = await resolvePrimaryRecommendRemotePath(hook, token);
  const existing = await githubGetContentByPath(hook, token, remotePath);
  const payload = {
    version: 1,
    savedAt: new Date().toISOString(),
    path: remotePath,
    recommendSettings: settings,
  };

  const body = {
    message: '[BaekjoonHub] update recommendation settings',
    content: encodeUtf8ToBase64(JSON.stringify(payload, null, 2)),
  };

  if (existing?.sha) {
    body.sha = existing.sha;
  }

  await githubPutContentByPath(hook, token, remotePath, body);
  return remotePath;
}

async function loadRecommendationSettingsFromRemote(hook, token) {
  const candidates = await resolveRecommendRemotePathCandidates(hook, token);

  for (let i = 0; i < candidates.length; i += 1) {
    const path = candidates[i];
    const data = await githubGetContentByPath(hook, token, path);
    if (!data || !data.content) continue;

    const decoded = decodeBase64ToUtf8(data.content);
    if (!decoded) continue;

    let parsed = null;
    try {
      parsed = JSON.parse(decoded);
    } catch (error) {
      throw new Error(`원격 설정 파일 파싱에 실패했습니다. (${path})`);
    }

    if (parsed && parsed.recommendSettings) {
      return { settings: parsed.recommendSettings, path };
    }
    if (parsed) {
      return { settings: parsed, path };
    }
  }

  return null;
}

async function resolvePrimaryRecommendRemotePath(hook, token) {
  const candidates = await resolveRecommendRemotePathCandidates(hook, token);
  return candidates[0];
}

async function resolveRecommendRemotePathCandidates(hook, token) {
  const roots = await findBaekjoonRootsFromRepo(hook, token);
  const paths = roots.map((root) => `${root}/${RECOMMEND_REMOTE_SETTINGS_SUFFIX}`);
  const legacyPaths = roots.map((root) => `${root}/${RECOMMEND_REMOTE_SETTINGS_LEGACY_SUFFIX}`);

  const localFallback = await buildLocalFallbackRecommendRemotePath();
  if (!paths.includes(localFallback)) {
    paths.push(localFallback);
  }
  legacyPaths.forEach((path) => {
    if (!paths.includes(path)) paths.push(path);
  });

  if (!paths.length) {
    return [`baekjoon/${RECOMMEND_REMOTE_SETTINGS_SUFFIX}`];
  }
  return paths;
}

async function findBaekjoonRootsFromRepo(hook, token) {
  const response = await githubApiFetch(`https://api.github.com/repos/${hook}/git/trees/HEAD?recursive=1`, token, '설정 저장 경로 탐색 실패');
  const tree = Array.isArray(response.tree) ? response.tree : [];
  const counter = new Map();

  tree.forEach((item) => {
    if (!item || item.type !== 'blob' || !item.path) return;
    const segments = String(item.path).split('/').filter((x) => x.length > 0);
    const idx = segments.findIndex((seg) => seg.toLowerCase() === 'baekjoon');
    if (idx < 0) return;

    const root = segments.slice(0, idx + 1).join('/');
    counter.set(root, (counter.get(root) || 0) + 1);
  });

  return Array.from(counter.entries())
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].length - b[0].length;
    })
    .map((x) => x[0]);
}

async function buildLocalFallbackRecommendRemotePath() {
  const local = await getStorageLocal(['BaekjoonHub_BaseDir']);
  const baseDir = normalizePathSegment(local.BaekjoonHub_BaseDir);
  const root = baseDir ? `${baseDir}/baekjoon` : 'baekjoon';
  return `${root}/${RECOMMEND_REMOTE_SETTINGS_SUFFIX}`;
}

function normalizePathSegment(path) {
  return String(path || '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
}

function getTodayDayKey() {
  const index = new Date().getDay();
  return WEEKDAY_ORDER[index];
}

function getDateKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function hashRecommendationSettings(settings) {
  const normalizedTags = {};
  WEEKDAY_ORDER.forEach((dayKey) => {
    normalizedTags[dayKey] = normalizeTagArray(settings.weekdayTags[dayKey]).join(',');
  });

  return JSON.stringify({
    count: settings.count,
    minLevel: settings.minLevel,
    maxLevel: settings.maxLevel,
    excludeNonKorean: Boolean(settings.excludeNonKorean),
    weekdayTags: normalizedTags,
  });
}

function isValidRecommendationCache(cache, dateKey, dayKey, configHash) {
  if (!cache) return false;
  if (cache.dateKey !== dateKey) return false;
  if (cache.dayKey !== dayKey) return false;
  if (cache.configHash !== configHash) return false;
  if (!Array.isArray(cache.items) || cache.items.length === 0) return false;
  return cache.items.every(item => Number.isInteger(item?.level) && TIER_LABELS[item.level] === item.tierLabel);
}

async function fetchSolvedProblemIdsFromGitHub(hook, token) {
  const response = await githubApiFetch(`https://api.github.com/repos/${hook}/git/trees/HEAD?recursive=1`, token, '저장소 트리 조회 실패');
  const tree = Array.isArray(response.tree) ? response.tree : [];
  const solvedIds = new Set();

  const readmeBlobs = [];
  tree.forEach((item) => {
    if (!item || item.type !== 'blob' || !item.path) return;
    extractProblemIdsFromText(item.path).forEach((id) => solvedIds.add(id));

    if (/readme\.md$/i.test(item.path) && /baekjoon|백준/i.test(item.path)) {
      readmeBlobs.push(item);
    }
  });

  let processed = 0;
  await asyncPool(5, readmeBlobs, async (item) => {
    try {
      const blob = await githubApiFetch(`https://api.github.com/repos/${hook}/git/blobs/${item.sha}`, token, 'README blob 조회 실패');
      const text = decodeBase64ToUtf8(blob.content || '');
      extractProblemIdsFromText(text).forEach((id) => solvedIds.add(id));
    } catch (error) {
      console.log('Failed to parse README blob', item.path, error?.message || error);
    } finally {
      processed += 1;
      if (processed % 40 === 0 || processed === readmeBlobs.length) {
        setRecommendStatus(`GitHub 업로드 문제 파싱 중... (${processed}/${readmeBlobs.length})`);
      }
    }
  });

  return solvedIds;
}

async function fetchBaekjoonTagMap() {
  try {
    const res = await fetch('https://www.acmicpc.net/problem/tags');
    if (!res.ok) {
      throw new Error(`BOJ 태그 목록 조회 실패 (${res.status})`);
    }

    const html = await res.text();
    const doc = parseBaekjoonHtml(html);
    const anchors = Array.from(doc.querySelectorAll('a[href*="/problem/tag/"]'));

    const byExact = new Map();
    const tagList = [];
    const idSet = new Set();

    anchors.forEach((anchor) => {
      const href = anchor.getAttribute('href') || '';
      const match = href.match(/problem\/tag\/(\d+)/);
      if (!match) return;

      const id = Number(match[1]);
      const name = cleanTagName(anchor.textContent || '');
      if (!name) return;

      if (!idSet.has(id)) {
        tagList.push({ id, name });
        idSet.add(id);
      }

      const normalized = normalizeTagName(name);
      if (normalized && !byExact.has(normalized)) {
        byExact.set(normalized, { id, name });
      }

      const withoutAlgorithm = normalizeTagName(name.replace(/알고리즘/g, ''));
      if (withoutAlgorithm && !byExact.has(withoutAlgorithm)) {
        byExact.set(withoutAlgorithm, { id, name });
      }
    });

    if (tagList.length > 0) {
      return { byExact, tagList };
    }
  } catch (error) {
    console.log('Failed to parse BOJ tags page, fallback to solved.ac tags', error?.message || error);
  }

  const fallback = await fetchSolvedACTagMap();
  if (!fallback || !fallback.tagList || fallback.tagList.length === 0) {
    throw new Error('BOJ 태그 목록을 파싱하지 못했습니다.');
  }
  return fallback;
}

async function fetchSolvedACTagMap() {
  const result = await chrome.runtime.sendMessage({ sender: 'popup', task: 'SolvedTags' });
  if (result?.error) throw new Error(result.error);
  if (!Array.isArray(result?.tags)) throw new Error('solved.ac 태그 목록을 확인할 수 없습니다.');

  const byExact = new Map();
  const tagList = [];
  const idSet = new Set();

  result.tags.forEach((item) => {
    const id = item?.id;
    if (!Number.isInteger(id) || id <= 0) return;
    const name = cleanTagName(item.names?.ko || item.names?.en || item.key || '');
    if (!name) return;

    if (!idSet.has(id)) {
      tagList.push({ id, name });
      idSet.add(id);
    }

    const normalized = normalizeTagName(name);
    if (normalized && !byExact.has(normalized)) {
      byExact.set(normalized, { id, name });
    }

    const withoutAlgorithm = normalizeTagName(name.replace(/알고리즘/g, ''));
    if (withoutAlgorithm && !byExact.has(withoutAlgorithm)) {
      byExact.set(withoutAlgorithm, { id, name });
    }
  });

  return { byExact, tagList };
}

function resolveRequestedTags(requestedTags, tagMap) {
  const resolved = [];
  const unresolved = [];
  const usedIds = new Set();

  requestedTags.forEach((tagName) => {
    const normalized = normalizeTagName(tagName);
    if (!normalized) return;

    let matched = tagMap.byExact.get(normalized);

    if (!matched) {
      matched = tagMap.tagList.find((tag) => {
        const key = normalizeTagName(tag.name);
        return key.includes(normalized) || normalized.includes(key);
      });
    }

    if (!matched) {
      unresolved.push(tagName);
      return;
    }

    if (usedIds.has(matched.id)) return;
    usedIds.add(matched.id);
    resolved.push(matched);
  });

  return { resolved, unresolved };
}

async function buildRecommendations(tags, settings, solvedProblemIds) {
  const maxPagePerTag = Math.min(20, Math.max(5, settings.count * 2));
  const sampledTagCount = Math.min(settings.count, tags.length);
  const requestedUrlSet = new Set();
  const sampledTags = sampleWithoutReplacement(tags, sampledTagCount);
  const debugStats = {
    solvedSetSize: solvedProblemIds instanceof Set ? solvedProblemIds.size : 0,
    sampledTags: sampledTags.map((tag) => ({ id: tag.id, name: tag.name })),
    pages: [],
    totals: {
      rows: 0,
      excludedNonKorean: 0,
      excludedSolved: 0,
      duplicateInTag: 0,
      added: 0,
    },
  };
  const tagStates = sampledTags.map((tag) => ({
    tag,
    nextPage: 1,
    done: false,
    candidates: [],
    seenProblemIds: new Set(),
    selectedCount: 0,
  }));
  const selected = [];
  const selectedIdSet = new Set();
  const pickCountByTag = {};
  sampledTags.forEach((tag) => {
    pickCountByTag[tag.id] = 0;
  });

  // 1차: 샘플된 각 유형에서 "한 페이지씩" 순환 조회하며 1문제씩 확보 시도
  let phase1Guard = 0;
  while (selected.length < settings.count && phase1Guard < 1000) {
    phase1Guard += 1;
    const pendingStates = tagStates.filter((state) => state.selectedCount === 0 && !state.done);
    if (pendingStates.length === 0) break;

    let progressed = false;
    for (let i = 0; i < pendingStates.length && selected.length < settings.count; i += 1) {
      const state = pendingStates[i];
      const beforePage = state.nextPage;
      await fillTagStateOnePage(state, settings, solvedProblemIds, maxPagePerTag, requestedUrlSet, debugStats);
      if (state.nextPage !== beforePage) progressed = true;

      const item = popRandomCandidate(state, selectedIdSet);
      if (!item) continue;
      selected.push(item);
      selectedIdSet.add(item.problemId);
      state.selectedCount += 1;
      pickCountByTag[state.tag.id] = (pickCountByTag[state.tag.id] || 0) + 1;
      progressed = true;
    }

    if (!progressed) break;
  }

  // 2차: 선택한 유형 수보다 추천 개수가 많을 때만(어쩔 수 없이) 유형 중복 허용
  const allowDuplicateTags = settings.count > sampledTagCount;
  if (allowDuplicateTags) {
    let guard = 0;
    while (selected.length < settings.count && guard < 1000) {
      guard += 1;

      const pickedBeforeFetch = pickFromTagPools(tagStates, selected, selectedIdSet, pickCountByTag, settings.count);
      if (selected.length >= settings.count) break;

      const activeStates = tagStates.filter((state) => !state.done);
      if (activeStates.length === 0) break;

      let fetchedAny = false;
      for (let i = 0; i < activeStates.length; i += 1) {
        const state = activeStates[i];
        const beforePage = state.nextPage;
        await fillTagStateOnePage(state, settings, solvedProblemIds, maxPagePerTag, requestedUrlSet, debugStats);
        if (state.nextPage !== beforePage) fetchedAny = true;
      }

      const pickedAfterFetch = pickFromTagPools(tagStates, selected, selectedIdSet, pickCountByTag, settings.count);
      if (!fetchedAny && pickedBeforeFetch === 0 && pickedAfterFetch === 0) {
        break;
      }
      if (fetchedAny && pickedBeforeFetch === 0 && pickedAfterFetch === 0) {
        const hasFuture = tagStates.some((state) => !state.done && state.nextPage <= maxPagePerTag);
        if (!hasFuture) break;
      }
    }
  }

  const noCandidateTags = tagStates
    .filter((state) => state.selectedCount === 0)
    .map((state) => state.tag.name);

  return {
    items: selected.slice(0, settings.count),
    sampledTagNames: sampledTags.map((tag) => tag.name),
    noCandidateTags,
    requestedUrls: Array.from(requestedUrlSet),
    debugStats,
  };
}

async function fillTagStateOnePage(state, settings, solvedProblemIds, maxPagePerTag, requestedUrlSet, debugStats) {
  if (state.done) return;
  if (state.nextPage > maxPagePerTag) {
    state.done = true;
    return;
  }

  const currentPage = state.nextPage;
  const pageResult = await fetchProblemIdsByTagPage(state.tag.id, currentPage, settings);
  if (requestedUrlSet instanceof Set) {
    if (Array.isArray(pageResult?.requestedUrls)) {
      pageResult.requestedUrls.forEach((url) => {
        if (url) requestedUrlSet.add(url);
      });
    } else if (pageResult?.requestedUrl) {
      requestedUrlSet.add(pageResult.requestedUrl);
    }
  }
  state.nextPage += 1;
  if (pageResult.endReached || state.nextPage > maxPagePerTag + 1) {
    state.done = true;
  }
  const items = Array.isArray(pageResult.items) ? pageResult.items : [];
  let excludedNonKorean = 0;
  let excludedSolved = 0;
  let duplicateInTag = 0;
  let added = 0;
  const solvedMatchedSample = [];

  items.forEach((item) => {
    const problemId = String(item.problemId);
    const title = String(item.title || '');
    if (settings.excludeNonKorean && !hasKoreanText(title)) {
      excludedNonKorean += 1;
      return;
    }

    if (solvedProblemIds.has(problemId)) {
      excludedSolved += 1;
      if (solvedMatchedSample.length < 5) {
        solvedMatchedSample.push(problemId);
      }
      return;
    }

    const candidate = {
      problemId,
      title: item.title || problemId,
      level: null,
      tierLabel: '조회 실패',
      tagId: state.tag.id,
      tagName: state.tag.name,
    };

    if (state.seenProblemIds.has(candidate.problemId)) {
      duplicateInTag += 1;
      return;
    }
    state.seenProblemIds.add(candidate.problemId);
    state.candidates.push(candidate);
    added += 1;
  });

  if (debugStats && Array.isArray(debugStats.pages) && debugStats.totals) {
    debugStats.pages.push({
      tagId: state.tag.id,
      tagName: state.tag.name,
      page: currentPage,
      url: Array.isArray(pageResult.requestedUrls)
        ? pageResult.requestedUrls.join(' -> ')
        : (pageResult.requestedUrl || ''),
      parserMode: pageResult.parserMode || '',
      fetchSource: pageResult.fetchSource || '',
      responseStatus: Number(pageResult.responseStatus || 0),
      responseFinalUrl: pageResult.responseFinalUrl || '',
      responseContentType: pageResult.responseContentType || '',
      responseContentLength: pageResult.responseContentLength || '',
      htmlLength: Number(pageResult.htmlLength || 0),
      hasProblemsetTable: Boolean(pageResult.hasProblemsetTable),
      anchorCount: Number(pageResult.anchorCount || 0),
      raw: items.length,
      excludedNonKorean,
      excludedSolved,
      duplicateInTag,
      added,
      solvedMatchedSample,
    });
    if (debugStats.pages.length > 12) {
      debugStats.pages.shift();
    }

    debugStats.totals.rows += items.length;
    debugStats.totals.excludedNonKorean += excludedNonKorean;
    debugStats.totals.excludedSolved += excludedSolved;
    debugStats.totals.duplicateInTag += duplicateInTag;
    debugStats.totals.added += added;
  }
}

async function hydrateRecommendationLevels(items) {
  let warning = '';
  for (const item of items) {
    try {
      const problem = await chrome.runtime.sendMessage({
        sender: 'popup', task: 'SolvedApiCall', problemId: item.problemId,
      });
      if (problem?.error) throw new Error(problem.error);
      if (String(problem?.problemId) !== String(item.problemId) || !Number.isInteger(problem?.level) || !TIER_LABELS[problem.level]) {
        throw new Error('solved.ac 응답에서 티어를 확인할 수 없습니다.');
      }
      item.level = problem.level;
      item.tierLabel = TIER_LABELS[problem.level];
      if (!item.title || item.title === String(item.problemId)) {
        item.title = problem.titleKo || item.title;
      }
    } catch (error) {
      warning = ` 티어 조회 실패: ${error.message}`;
    }
  }
  return warning;
}

function popRandomCandidate(state, selectedIdSet) {
  if (!Array.isArray(state.candidates) || state.candidates.length === 0) return null;
  const available = state.candidates.filter((item) => !selectedIdSet.has(item.problemId));
  state.candidates = available;
  if (!available.length) return null;
  const index = Math.floor(Math.random() * available.length);
  const [picked] = state.candidates.splice(index, 1);
  return picked || null;
}

function pickFromTagPools(tagStates, selected, selectedIdSet, pickCountByTag, targetCount) {
  let added = 0;
  const diversityMode = targetCount >= 2 && tagStates.length >= 2;

  while (selected.length < targetCount) {
    const orderedStates = diversityMode
      ? [...tagStates].sort((a, b) => {
        const countDiff = (pickCountByTag[a.tag.id] || 0) - (pickCountByTag[b.tag.id] || 0);
        if (countDiff !== 0) return countDiff;
        return a.tag.id - b.tag.id;
      })
      : tagStates;

    let chosenState = null;
    for (let i = 0; i < orderedStates.length; i += 1) {
      const state = orderedStates[i];
      const candidate = popRandomCandidate(state, selectedIdSet);
      if (!candidate) continue;
      chosenState = state;
      chosenState.__pickedCandidate = candidate;
      break;
    }

    if (!chosenState || !chosenState.__pickedCandidate) break;
    const item = chosenState.__pickedCandidate;
    delete chosenState.__pickedCandidate;
    selected.push(item);
    selectedIdSet.add(item.problemId);
    pickCountByTag[chosenState.tag.id] = (pickCountByTag[chosenState.tag.id] || 0) + 1;
    chosenState.selectedCount += 1;
    added += 1;
  }

  return added;
}

async function fetchProblemIdsByTagPage(tagId, page, settings) {
  const primaryUrl = buildProblemsetUrl(tagId, page, settings, 'random_desc');
  const requestedUrls = [primaryUrl];
  const primaryResult = await fetchAndParseProblemsetPage(primaryUrl);
  const toPageResult = (result, options = {}) => ({
    items: Array.isArray(options.items) ? options.items : (Array.isArray(result?.items) ? result.items : []),
    endReached: typeof options.endReached === 'boolean'
      ? options.endReached
      : Boolean(result?.endReached),
    requestedUrls,
    parserMode: result?.parserMode || '',
    fetchSource: result?.fetchSource || '',
    responseStatus: Number(result?.responseStatus || 0),
    responseFinalUrl: result?.responseFinalUrl || '',
    responseContentType: result?.responseContentType || '',
    responseContentLength: result?.responseContentLength || '',
    htmlLength: Number(result?.htmlLength || 0),
    hasProblemsetTable: Boolean(result?.hasProblemsetTable),
    anchorCount: Number(result?.anchorCount || 0),
  });

  if (primaryResult.items.length > 0) {
    return toPageResult(primaryResult);
  }

  // random_desc에서 0건이 발생하는 환경이 있어 ac_desc로 1회 폴백
  const fallbackUrl = buildProblemsetUrl(tagId, page, settings, 'ac_desc');
  if (fallbackUrl !== primaryUrl) {
    requestedUrls.push(fallbackUrl);
    const fallbackResult = await fetchAndParseProblemsetPage(fallbackUrl);
    if (fallbackResult.items.length > 0) {
      return toPageResult(fallbackResult, {
        items: shuffle(fallbackResult.items),
      });
    }
    return toPageResult(fallbackResult, { items: [], endReached: true });
  }

  return toPageResult(primaryResult, { items: [], endReached: true });
}

function buildTierFilterValues(minLevel, maxLevel) {
  const min = Number(minLevel);
  const max = Number(maxLevel);
  if (!Number.isInteger(min) || !Number.isInteger(max)) return [];

  const start = Math.max(1, Math.min(30, Math.min(min, max)));
  const end = Math.max(1, Math.min(30, Math.max(min, max)));
  const values = [];
  for (let tier = start; tier <= end; tier += 1) {
    values.push(tier);
  }
  return values;
}

function buildProblemsetUrl(tagId, page, settings, sort) {
  // /problem/tag/{id} 는 환경에 따라 http problemset 으로 리다이렉트되며 CORS가 발생할 수 있어,
  // 리다이렉트 대상 URL을 https로 직접 호출한다.
  const params = new URLSearchParams();
  params.set('sort', String(sort || 'random_desc'));
  params.append('algo', String(tagId));
  params.set('algo_if', 'and');
  if (page > 1) {
    params.set('page', String(page));
  }

  const tierValues = buildTierFilterValues(settings?.minLevel, settings?.maxLevel);
  if (tierValues.length) {
    params.set('tier', tierValues.join(','));
  }

  return `https://www.acmicpc.net/problemset?${params.toString()}`;
}

async function fetchAndParseProblemsetPage(url) {
  let html = '';
  let responseStatus = 0;
  let responseFinalUrl = url;
  let responseContentType = '';
  let responseContentLength = '';
  let fetchSource = 'popup-fetch';

  const popupRes = await fetch(url, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    redirect: 'follow',
  });
  responseStatus = popupRes.status;
  responseFinalUrl = popupRes.url || url;
  responseContentType = popupRes.headers.get('content-type') || '';
  responseContentLength = popupRes.headers.get('content-length') || '';

  if (!popupRes.ok) {
    throw new Error(`BOJ 문제 목록 조회 실패 (${popupRes.status}) - ${url}`);
  }

  html = await popupRes.text();
  if (!html || html.length === 0) {
    const proxy = await fetchTextViaBackground(url);
    if (proxy && proxy.ok && typeof proxy.text === 'string') {
      html = proxy.text;
      fetchSource = 'background-fetch';
      responseStatus = Number(proxy.status || 0);
      responseFinalUrl = proxy.finalUrl || url;
      responseContentType = proxy.contentType || '';
      responseContentLength = proxy.contentLength || '';
    }
  }

  const doc = parseBaekjoonHtml(html);
  const htmlLength = String(html || '').length;
  const hasProblemsetTable = !!doc.querySelector('table#problemset');

  const scopedAnchors = Array.from(doc.querySelectorAll('#problemset a[href^="/problem/"]'));
  const tableAnchors = Array.from(doc.querySelectorAll('table a[href^="/problem/"]'));
  const globalAnchors = Array.from(doc.querySelectorAll('a[href^="/problem/"]'));
  const anchors = scopedAnchors.length
    ? scopedAnchors
    : (tableAnchors.length ? tableAnchors : globalAnchors);
  const anchorCount = anchors.length;

  const byId = new Map();
  const upsertCandidate = (problemId, rawTitle) => {
    const text = cleanTagName(rawTitle || '');
    const prev = byId.get(problemId);
    const prevTitle = prev?.title || problemId;
    const prevScore = Number(prev?.score || 0);
    const nextScore = /[A-Za-z가-힣]/.test(text) ? 2 : (/\d/.test(text) ? 1 : 0);
    const shouldReplace = !prev
      || nextScore > prevScore
      || (nextScore === prevScore && text.length > prevTitle.length);

    if (shouldReplace) {
      byId.set(problemId, {
        problemId,
        title: text || prevTitle || problemId,
        score: nextScore,
      });
    }
  };

  anchors.forEach((anchor) => {
    const href = anchor.getAttribute('href') || '';
    const match = href.match(/\/problem\/(\d+)/);
    if (!match) return;

    const problemId = String(match[1]);
    upsertCandidate(problemId, anchor.textContent || '');
  });

  let parserMode = 'dom';
  if (byId.size === 0) {
    parserMode = 'regex-anchor';
    const anchorRegex = /<a\b[^>]*href=["'](?:https?:\/\/www\.acmicpc\.net)?\/problem\/(\d{3,6})["'][^>]*>([\s\S]*?)<\/a>/gi;
    let match = anchorRegex.exec(html);
    while (match !== null) {
      const problemId = String(match[1]);
      const inner = stripHtmlTags(match[2] || '');
      upsertCandidate(problemId, inner);
      match = anchorRegex.exec(html);
    }
  }

  if (byId.size === 0) {
    parserMode = 'td-problem-id';
    const ids = Array.from(doc.querySelectorAll('td.list_problem_id'))
      .map((td) => cleanTagName(td.textContent || ''))
      .map((text) => {
        const matched = text.match(/(\d{3,6})/);
        return matched ? String(matched[1]) : '';
      })
      .filter((id) => id.length > 0);

    ids.forEach((problemId) => {
      upsertCandidate(problemId, problemId);
    });
  }

  if (byId.size === 0) {
    parserMode = 'regex-id-only';
    const idRegex = /\/problem\/(\d{3,6})/g;
    let match = idRegex.exec(html);
    while (match !== null) {
      const problemId = String(match[1]);
      upsertCandidate(problemId, problemId);
      match = idRegex.exec(html);
    }
  }

  const items = Array.from(byId.values()).map((item) => ({
    problemId: item.problemId,
    title: item.title || item.problemId,
  }));

  return {
    items,
    endReached: items.length === 0,
    parserMode,
    fetchSource,
    responseStatus,
    responseFinalUrl,
    responseContentType,
    responseContentLength,
    htmlLength,
    hasProblemsetTable,
    anchorCount,
  };
}

function formatCandidateUrlDebug(urls) {
  if (!Array.isArray(urls) || urls.length === 0) return '';
  const maxLinks = 5;
  const visible = urls.slice(0, maxLinks);
  const extra = urls.length - visible.length;
  const summary = visible.join(' | ');
  if (extra > 0) {
    return ` 사용링크: ${summary} 외 ${extra}개`;
  }
  return ` 사용링크: ${summary}`;
}

function formatCandidateStatsDebug(stats) {
  if (!stats || typeof stats !== 'object') return '';
  const totals = stats.totals || {};
  const pages = Array.isArray(stats.pages) ? stats.pages : [];
  const solvedSetSize = Number.isInteger(stats.solvedSetSize) ? stats.solvedSetSize : 0;
  const sampledTags = Array.isArray(stats.sampledTags)
    ? stats.sampledTags.map((tag) => tag.name).filter((x) => !!x).join(', ')
    : '';

  const pageSummary = pages.slice(-3).map((page) => {
    const sample = Array.isArray(page.solvedMatchedSample) && page.solvedMatchedSample.length > 0
      ? `,기풀이샘플=${page.solvedMatchedSample.join('/')}`
      : '';
    const mode = `,파서=${page.parserMode || 'unknown'}`;
    const shape = `,html=${page.htmlLength || 0},table=${page.hasProblemsetTable ? 1 : 0},a=${page.anchorCount || 0}`;
    const response = `,src=${page.fetchSource || 'unknown'},st=${page.responseStatus || 0},ct=${page.responseContentType || '-'},cl=${page.responseContentLength || '-'}`;
    return `${page.tagName}#${page.page}(원본${page.raw},비한글제외${page.excludedNonKorean || 0},기풀이제외${page.excludedSolved},중복제외${page.duplicateInTag},추가${page.added}${mode}${shape}${response}${sample})`;
  }).join(' | ');

  const totalsPart = ` solvedSet=${solvedSetSize},전체원본=${totals.rows || 0},전체비한글제외=${totals.excludedNonKorean || 0},전체기풀이제외=${totals.excludedSolved || 0},전체중복제외=${totals.duplicateInTag || 0},전체후보추가=${totals.added || 0}`;
  const tagsPart = sampledTags ? `,샘플유형=${sampledTags}` : '';
  const pagesPart = pageSummary ? `,최근페이지=${pageSummary}` : '';

  return ` 디버그:${totalsPart}${tagsPart}${pagesPart}`;
}

function sampleWithoutReplacement(arr, count) {
  const copy = [...arr];
  const target = Math.max(0, Math.min(copy.length, count));
  const sampled = [];

  for (let i = 0; i < target; i += 1) {
    const index = Math.floor(Math.random() * copy.length);
    sampled.push(copy[index]);
    copy.splice(index, 1);
  }

  return sampled;
}

async function githubRepoRequest(url, token, method = 'GET', body = null, errorPrefix = 'GitHub 요청 실패') {
  const options = {
    method,
    headers: {
      Authorization: `token ${token}`,
      Accept: 'application/vnd.github.v3+json',
    },
  };
  if (body !== null && body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  const res = await fetch(url, options);
  let data = null;
  try {
    data = await res.json();
  } catch (error) {
    data = null;
  }

  if (!res.ok) {
    const message = data?.message || `${res.status}`;
    throw new Error(`${errorPrefix}: ${message}`);
  }

  return data;
}

async function githubApiFetch(url, token, errorPrefix) {
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `token ${token}`,
      Accept: 'application/vnd.github.v3+json',
    },
  });

  let data = null;
  try {
    data = await res.json();
  } catch (error) {
    data = null;
  }

  if (!res.ok) {
    const message = data?.message || `${res.status}`;
    throw new Error(`${errorPrefix}: ${message}`);
  }

  return data;
}

async function githubGetContentByPath(hook, token, path) {
  const encodedPath = encodeGithubPath(path);
  const res = await fetch(`https://api.github.com/repos/${hook}/contents/${encodedPath}`, {
    method: 'GET',
    headers: {
      Authorization: `token ${token}`,
      Accept: 'application/vnd.github.v3+json',
    },
  });

  let data = null;
  try {
    data = await res.json();
  } catch (error) {
    data = null;
  }

  if (res.status === 404) return null;
  if (!res.ok) {
    const message = data?.message || `${res.status}`;
    throw new Error(`원격 설정 파일 조회 실패: ${message}`);
  }

  return data;
}

async function githubPutContentByPath(hook, token, path, body) {
  const encodedPath = encodeGithubPath(path);
  const res = await fetch(`https://api.github.com/repos/${hook}/contents/${encodedPath}`, {
    method: 'PUT',
    headers: {
      Authorization: `token ${token}`,
      Accept: 'application/vnd.github.v3+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  let data = null;
  try {
    data = await res.json();
  } catch (error) {
    data = null;
  }

  if (!res.ok) {
    const message = data?.message || `${res.status}`;
    throw new Error(`원격 설정 파일 저장 실패: ${message}`);
  }

  return data;
}

function encodeGithubPath(path) {
  return String(path || '')
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

function encodeUtf8ToBase64(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function decodeBase64ToUtf8(content) {
  const normalized = String(content || '').replace(/\n/g, '');
  if (!normalized) return '';

  try {
    const binary = atob(normalized);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    return new TextDecoder('utf-8').decode(bytes);
  } catch (error) {
    return '';
  }
}

function extractProblemIdsFromText(text) {
  const ids = [];
  if (!text) return ids;

  const linkRegex = /acmicpc\.net\/problem\/(\d{3,6})/g;
  let match = linkRegex.exec(text);
  while (match !== null) {
    ids.push(String(match[1]));
    match = linkRegex.exec(text);
  }

  const pathRegex = /(?:^|\/)(\d{3,6})(?:[._-]|$)/g;
  match = pathRegex.exec(text);
  while (match !== null) {
    ids.push(String(match[1]));
    match = pathRegex.exec(text);
  }

  return ids;
}

function cleanTagName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim();
}

function stripHtmlTags(text) {
  return String(text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasKoreanText(text) {
  return /[가-힣]/.test(String(text || ''));
}

async function fetchTextViaBackground(url) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({
        sender: 'popup',
        task: 'FetchText',
        url,
      }, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        if (!response || !response.success) {
          resolve(null);
          return;
        }
        resolve(response);
      });
    } catch (error) {
      resolve(null);
    }
  });
}

function normalizeTagName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

async function getStorageLocal(keys) {
  return new Promise((resolve) => {
    chrome.storage.local.get(keys, (data) => resolve(data || {}));
  });
}

async function setStorageLocal(obj) {
  return new Promise((resolve) => {
    chrome.storage.local.set(obj, () => resolve());
  });
}

async function asyncPool(limit, array, iteratorFn) {
  const ret = [];
  const executing = [];

  for (let i = 0; i < array.length; i += 1) {
    const item = array[i];
    const p = Promise.resolve().then(() => iteratorFn(item, i));
    ret.push(p);

    if (limit <= array.length) {
      const e = p.then(() => executing.splice(executing.indexOf(e), 1));
      executing.push(e);
      if (executing.length >= limit) {
        await Promise.race(executing);
      }
    }
  }

  return Promise.all(ret);
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

const solvedClientForm = document.getElementById('solved-client-form');
const solvedClientStatus = document.getElementById('solved-client-status');
const solvedClientDialog = document.getElementById('solved-client-dialog');
document.getElementById('open-solved-client').addEventListener('click', async () => {
  solvedClientForm.reset();
  solvedClientStatus.textContent = '';
  try {
    const { solvedClient } = await chrome.storage.local.get('solvedClient');
    if (solvedClient?.id) {
      solvedClientForm.elements.clientId.value = solvedClient.id;
      solvedClientStatus.textContent = '인증 정보가 저장되어 있습니다. 교체하려면 새 Secret을 입력하세요.';
    }
  } catch {
    solvedClientStatus.textContent = '인증 정보를 불러오지 못했습니다.';
  }
  if (!solvedClientDialog.open) solvedClientDialog.showModal();
});
document.getElementById('close-solved-client').addEventListener('click', () => solvedClientDialog.close());
solvedClientDialog.addEventListener('close', () => solvedClientForm.reset());
solvedClientForm.addEventListener('submit', async event => {
  event.preventDefault();
  const id = solvedClientForm.elements.clientId.value.trim();
  const secret = solvedClientForm.elements.clientSecret.value.trim();
  if (!id || !secret) {
    solvedClientStatus.textContent = 'Client ID와 Client Secret을 입력하세요.';
    return;
  }
  try {
    await chrome.storage.local.set({ solvedClient: { id, secret } });
    solvedClientForm.elements.clientSecret.value = '';
    solvedClientStatus.textContent = '저장했습니다.';
  } catch {
    solvedClientStatus.textContent = '인증 정보를 저장하지 못했습니다.';
  }
});
document.getElementById('clear-solved-client').addEventListener('click', async () => {
  try {
    await chrome.storage.local.remove('solvedClient');
    solvedClientForm.reset();
    solvedClientStatus.textContent = '삭제했습니다.';
  } catch {
    solvedClientStatus.textContent = '인증 정보를 삭제하지 못했습니다.';
  }
});
