/**
 * solvedac 문제 데이터를 파싱해오는 함수.
 * @param {int} problemId
 */
async function SolvedApiCall(problemId) {
  if (!/^\d+$/.test(problemId)) throw new Error('백준 문제 번호를 확인해 주세요.');
  const data = await fetchSolvedAcV4(`problems/${problemId}`);
  if (Number(data.problemId) !== Number(problemId) || !Number.isInteger(data.level)
      || data.level < 0 || data.level > 31) throw new Error('solved.ac 문제 번호 또는 난이도를 확인할 수 없습니다.');
  return {
    problemId: data.problemId,
    level: data.level,
    titleKo: data.titles?.find(t => t.language === 'ko')?.title,
    tags: data.tags || [],
  };
}

async function fetchSolvedAcV4(path) {
  const { solvedClient } = await chrome.storage.local.get('solvedClient');
  if (!solvedClient?.id || !solvedClient?.secret) {
    throw new Error('팝업의 solved.ac 티어 인증 설정에서 Client ID와 Client Secret을 저장해 주세요.');
  }
  const res = await fetch(`https://solved.ac/api/v4/${path}`, {
    headers: { 'x-client-id': solvedClient.id, 'x-client-secret': solvedClient.secret },
    redirect: 'error',
  });
  if (!res.ok) throw new Error(`solved.ac 조회 실패 (HTTP ${res.status})`);
  return res.json();
}

async function FetchText(url) {
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    redirect: 'follow',
  });

  const text = await res.text();
  return {
    ok: res.ok,
    status: res.status,
    redirected: res.redirected,
    finalUrl: res.url,
    contentType: res.headers.get('content-type') || '',
    contentLength: res.headers.get('content-length') || '',
    text,
  };
}

function handleMessage(request, sender, sendResponse) {
  if (request && request.closeWebPage === true && request.isSuccess === true) {
    /* Set username */
    chrome.storage.local.set(
      { BaekjoonHub_username: request.username } /* , () => {
      window.localStorage.BaekjoonHub_username = request.username;
    } */,
    );

    /* Set token */
    chrome.storage.local.set(
      { BaekjoonHub_token: request.token } /* , () => {
      window.localStorage[request.KEY] = request.token;
    } */,
    );

    /* Close pipe */
    chrome.storage.local.set({ pipe_baekjoonhub: false }, () => {
      console.log('Closed pipe.');
    });

    // chrome.tabs.getSelected(null, function (tab) {
    //   chrome.tabs.remove(tab.id);
    // });

    /* Keep repo setup in popup flow. */
    if (sender?.tab?.id) {
      chrome.tabs.remove(sender.tab.id, () => { });
    }
  } else if (request && request.closeWebPage === true && request.isSuccess === false) {
    chrome.storage.local.set({ pipe_baekjoonhub: false });
  } else if (request?.task === 'SolvedApiCall' && ['baekjoon', 'popup'].includes(request.sender)) {
    SolvedApiCall(request.problemId).then(sendResponse).catch(error => sendResponse({ error: error.message }));
  } else if (request?.sender === 'popup' && request.task === 'SolvedTags') {
    fetchSolvedAcV4('tags').then(sendResponse).catch(error => sendResponse({ error: error.message }));
  } else if (request && request.sender === 'popup' && request.task === 'FetchText') {
    FetchText(request.url)
      .then((res) => sendResponse({ success: true, ...res }))
      .catch((error) => sendResponse({
        success: false,
        error: error?.message || String(error),
      }));
  }
  return true;
}

chrome.runtime.onMessage.addListener(handleMessage);
