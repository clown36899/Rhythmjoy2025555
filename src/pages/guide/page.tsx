import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import CalendarSearchModal from '../v2/components/CalendarSearchModal';

import '../../styles/pages/guide.css';

const GUIDE_DEBUG = import.meta.env.VITE_GUIDE_DEBUG === 'true';
const debugGuide = (...args: unknown[]) => {
  if (GUIDE_DEBUG) console.debug(...args);
};


export default function GuidePage() {
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);

  // Event search from header
  useEffect(() => {
    const handleOpenEventSearch = () => setShowGlobalSearch(true);
    window.addEventListener('openEventSearch', handleOpenEventSearch);
    return () => window.removeEventListener('openEventSearch', handleOpenEventSearch);
  }, []);

  useEffect(() => {
    // Kakao SDK 초기화
    if (window.Kakao) {
      if (!window.Kakao.isInitialized()) {
        debugGuide('[KakaoShare] 초기화 시도...');
        window.Kakao.init('4f36c4e35ab80c9bff7850e63341daa6');
        debugGuide('[KakaoShare] 초기화 완료:', window.Kakao.isInitialized());
      } else {
        debugGuide('[KakaoShare] 이미 초기화되어 있습니다.');
      }
    } else {
      console.warn('[KakaoShare] window.Kakao 객체를 찾을 수 없습니다. 스크립트 로드 실패 가능성.');
    }
  }, []);

  const handleKakaoShare = () => {
    debugGuide('[KakaoShare] 버튼 클릭됨');
    debugGuide('[KakaoShare] 현재 도메인:', window.location.origin);

    // 1. Kakao 객체 존재 확인
    if (!window.Kakao) {
      console.error('[KakaoShare] Error: window.Kakao is undefined');
      alert('카카오톡 SDK가 아직 로드되지 않았습니다. 잠시 후 다시 시도해 주세요.');
      return;
    }

    // 2. 초기화 안 되어 있으면 즉시 초기화 시도 (Lazy Init)
    if (!window.Kakao.isInitialized()) {
      debugGuide('[KakaoShare] Lazy Init 시도...');
      try {
        window.Kakao.init('4f36c4e35ab80c9bff7850e63341daa6');
        debugGuide('[KakaoShare] Lazy Init 성공');
      } catch (e) {
        console.error('[KakaoShare] Init 실패:', e);
      }
    }

    // 3. 공유하기 실행
    if (window.Kakao.isInitialized()) {
      debugGuide('[KakaoShare] sendDefault 호출 시작');

      try {
        window.Kakao.Share.sendDefault({
          objectType: 'feed',
          content: {
            title: '스윙 일정통합 플랫폼 댄스빌보드',
            description: '댄스빌보드에서 다양한 이벤트와 강습, 쇼핑정보를 확인하세요!',
            imageUrl: 'https://swingenjoy.com/kakao-share-card.png',
            link: {
              mobileWebUrl: 'https://swingenjoy.com',
              webUrl: 'https://swingenjoy.com',
            },
          },
          buttons: [
            {
              title: '구경하러 가기',
              link: {
                mobileWebUrl: 'https://swingenjoy.com',
                webUrl: 'https://swingenjoy.com',
              },
            },
          ],
        });
        debugGuide('[KakaoShare] sendDefault 호출 완료');
      } catch (err) {
        console.error('[KakaoShare] sendDefault 에러:', err);
        alert('카카오 공유 중 오류가 발생했습니다: ' + JSON.stringify(err));
      }
    } else {
      console.error('[KakaoShare] 초기화 실패 상태로 중단');
      alert('도메인 등록 문제로 카카오 공유를 사용할 수 없습니다. (현재 도메인: ' + window.location.origin + ')');
    }
  };

  const handleShare = async () => {
    const shareData = {
      title: '스윙 일정확인 플랫폼 댄스빌보드',
      text: '댄스빌보드에서 다양한 이벤트와 강습, 쇼핑정보를 확인하세요!',
      url: 'https://swingenjoy.com', // 공식 도메인 공유
    };

    // 1. Web Share API (모바일 기본 공유 화면) 우선 시도
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          console.error('Share failed:', err);
          // 공유 실패 시에만 클립보드 복사 시도
          copyToClipboard('https://swingenjoy.com', '링크가 복사되었습니다!\n친구에게 공유해보세요.');
        }
      }
    } else {
      // 2. 미지원 환경(PC 등)에서는 링크 복사
      copyToClipboard('https://swingenjoy.com', '링크가 복사되었습니다!\n친구에게 공유해보세요.');
    }
  };

  const copyToClipboard = (text: string, message: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text)
        .then(() => alert(message))
        .catch(() => fallbackCopy(text, message));
    } else {
      fallbackCopy(text, message);
    }
  };

  const fallbackCopy = (text: string, message: string) => {
    const textArea = document.createElement('textarea');
    try {
      textArea.value = text;

      // 화면 밖으로 보내기보다 보이지 않게 처리 (iOS 이슈 방지)
      textArea.style.position = "fixed";
      textArea.style.left = "-9999px";
      textArea.style.top = "0";

      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();

      const successful = document.execCommand('copy');

      if (successful) {
        alert(message);
      } else {
        throw new Error('Fallback copy failed');
      }
    } catch {
      prompt('아래 내용을 복사해 주세요.', text);
    } finally {
      textArea.remove();
    }
  };

  return (
    <div className="guide-page-container">
      <div className="guide-content">
        <div className="guide-hero-section">
          <h1 className="guide-hero-title">
            <i className="ri-megaphone-line" aria-hidden="true" />
            댄스빌보드 사용 안내
          </h1>
          <p className="guide-hero-subtitle">누구나 이벤트와 강습을 등록하고 공유할 수 있습니다.</p>
        </div>

        <div className="guide-features-grid">
          <div className="guide-feature-card">
            <i className="guide-card-icon ri-user-add-line" aria-hidden="true" />
            <h2>무료 등록</h2>
            <p>간편 로그인 후 일정을 등록하거나 수정할 수 있습니다.</p>
          </div>
          <div className="guide-feature-card">
            <i className="guide-card-icon ri-information-line" aria-hidden="true" />
            <h2>글 읽기</h2>
            <p>로그인 없이도 게시글을 읽을 수 있습니다.</p>
          </div>
          <div className="guide-feature-card">
            <i className="guide-card-icon ri-music-2-line" aria-hidden="true" />
            <h2>연습실 등록</h2>
            <p>누구나 연습실 정보를 등록하고 홍보할 수 있습니다.</p>
          </div>
          <div className="guide-feature-card">
            <i className="guide-card-icon ri-alert-line" aria-hidden="true" />
            <h2>유의사항</h2>
            <p>운영 정책을 위반한 글은 사전 안내 없이 수정되거나 삭제될 수 있습니다.</p>
          </div>
        </div>

        <div className="guide-action-section">
          <Link
            to="/board?category=free&write=suggestion"
            className="guide-share-button guide-suggestion-button"
          >
            <i className="ri-mail-send-line" aria-hidden="true"></i>
            <span>건의사항</span>
          </Link>
          <button
            onClick={handleKakaoShare}
            className="guide-share-button guide-kakao-button"
          >
            <i className="ri-kakao-talk-fill" aria-hidden="true" />
            <span>카카오톡 공유</span>
          </button>
          <button onClick={handleShare} className="guide-share-button">
            <i className="ri-share-line" aria-hidden="true" />
            <span>{typeof navigator.share === 'function' ? '공유하기' : '링크 복사'}</span>
          </button>
        </div>

        <div className="guide-footer-section">
          <div className="guide-footer-content">
            <p className="guide-footer-copyright">© 2025 제작-joy.</p>
            <div className="guide-footer-business">
              <p className="guide-footer-business-line">사업자등록번호: 205-10-01239</p>
              <p className="guide-footer-business-line">상호: 사당연습실 리듬앤조이</p>
            </div>
            <p className="guide-footer-contact">
              <a
                href="tel:010-4801-7180"
                onClick={(e) => {
                  const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
                  if (!isMobile) {
                    e.preventDefault();
                    copyToClipboard(e.currentTarget.href.replace(/^tel:/, ''), '전화번호가 복사되었습니다!');
                  }
                }}
                className="guide-footer-phone"
              >
                <i className="ri-phone-line"></i>
                010-4801-7180
              </a>
            </p>
            <p className="guide-footer-contact">
              <Link to="/privacy" className="guide-footer-link">
                개인정보 처리방침
              </Link>
            </p>
          </div>
        </div>
      </div>

      {/* Global Search Modal */}
      <CalendarSearchModal
        isOpen={showGlobalSearch}
        onClose={() => setShowGlobalSearch(false)}
        onSelectEvent={(event) => {
          // No-op or navigate
          debugGuide('Selected event:', event);
        }}
        searchMode="all"
      />
    </div >
  );
}
