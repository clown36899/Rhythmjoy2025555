import { useRef, useLayoutEffect, type ReactNode } from 'react';
import type { BoardPrefixId } from '../../../utils/boardPrefixId';
import './BoardPrefixTabBar.css';

interface BoardPrefixTabBarProps {
    prefixes: any[];
    selectedPrefixId: BoardPrefixId | null;
    onPrefixChange: (id: BoardPrefixId | null) => void;
    rightAction?: ReactNode;
}

export default function BoardPrefixTabBar({ prefixes, selectedPrefixId, onPrefixChange, rightAction }: BoardPrefixTabBarProps) {
    const scrollerRef = useRef<HTMLDivElement>(null);
    const activeRef = useRef<HTMLButtonElement>(null);

    // Auto-scroll to active item
    useLayoutEffect(() => {
        if (activeRef.current && scrollerRef.current) {
            activeRef.current.scrollIntoView({
                behavior: 'smooth',
                block: 'nearest',
                inline: 'center'
            });
        }
    }, [selectedPrefixId]);

    // 실제 데이터와 우측 액션이 모두 없으면 렌더링하지 않음
    if (prefixes.length === 0 && !rightAction) return null;

    return (
        <div className="board-prefix-tab-outer">
            <div className={`board-prefix-tab-bar ${rightAction ? 'has-right-action' : ''}`}>
                <div className="board-prefix-scroller" ref={scrollerRef}>
                    <button
                        className={`board-prefix-item ${selectedPrefixId === null ? 'active' : ''}`}
                        onClick={() => onPrefixChange(null)}
                        ref={selectedPrefixId === null ? activeRef : null}
                        aria-pressed={selectedPrefixId === null}
                        data-analytics-id="board_prefix_all"
                        data-analytics-type="tab"
                        data-analytics-title="머릿말: 전체"
                        data-analytics-section="board_prefix_tab_bar"
                    >
                        <span className="manual-label-wrapper">
                            <span className="translated-part">All</span>
                            <span className="fixed-part ko" translate="no">전체</span>
                            <span className="fixed-part en" translate="no">All</span>
                        </span>
                    </button>
                    {prefixes.map((prefix) => (
                        <button
                            key={prefix.id}
                            className={`board-prefix-item ${selectedPrefixId === prefix.id ? 'active' : ''}`}
                            onClick={() => onPrefixChange(prefix.id)}
                            ref={selectedPrefixId === prefix.id ? activeRef : null}
                            style={{
                                color: selectedPrefixId === prefix.id ? prefix.color : undefined,
                                borderColor: selectedPrefixId === prefix.id ? prefix.color : undefined
                            }}
                            aria-pressed={selectedPrefixId === prefix.id}
                            data-analytics-id={`board_prefix_${prefix.id}`}
                            data-analytics-type="tab"
                            data-analytics-title={`머릿말: ${prefix.name}`}
                            data-analytics-section="board_prefix_tab_bar"
                        >
                            <span className="manual-label-wrapper">
                                <span className="translated-part">{
                                    prefix.name === '공지' ? 'Notice' :
                                        prefix.name === '잡담' ? 'Discussion' :
                                            prefix.name === '질문' ? 'Question' :
                                                prefix.name === '정보' ? 'Info' :
                                                    prefix.name === '후기' ? 'Review' :
                                                        prefix.name === '건의/신청' ? 'Suggestion' :
                                                            prefix.name === '기타' ? 'Other' :
                                                                prefix.name
                                }</span>
                                <span className="fixed-part ko" translate="no">{prefix.name}</span>
                                <span className="fixed-part en" translate="no">{
                                    prefix.name === '공지' ? 'Notice' :
                                        prefix.name === '잡담' ? 'Discussion' :
                                            prefix.name === '질문' ? 'Question' :
                                                prefix.name === '정보' ? 'Info' :
                                                    prefix.name === '후기' ? 'Review' :
                                                        prefix.name === '건의/신청' ? 'Suggestion' :
                                                            prefix.name === '기타' ? 'Other' :
                                                                prefix.name
                                }</span>
                            </span>
                        </button>
                    ))}
                </div>
                {rightAction && (
                    <div className="board-prefix-right-action">
                        {rightAction}
                    </div>
                )}
            </div>
        </div>
    );
}
