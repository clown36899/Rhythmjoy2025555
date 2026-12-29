
import { useState, useEffect, useCallback } from "react";
import { fetchCafe24EventById, isCafe24EventsBackendEnabled } from "../../../lib/cafe24EventsApi";
import { cafe24 } from "../../../lib/cafe24Client";
import type { Event as AppEvent } from "../../../lib/cafe24Client";

const getSafeRect = (element: Element | null | undefined) => {
    if (!element || !element.isConnected) return null;
    try {
        return element.getBoundingClientRect();
    } catch {
        return null;
    }
};

interface UseDeepLinkLogicProps {
    setCurrentMonth: (date: Date) => void;
}

export function useDeepLinkLogic({ setCurrentMonth }: UseDeepLinkLogicProps) {
    const [qrLoading, setQrLoading] = useState(false);
    const [highlightEvent, setHighlightEvent] = useState<{ id: number | string; nonce: number } | null>(null);
    const [sharedEventId, setSharedEventId] = useState<number | string | null>(null);
    const [pendingSharedEvent, setPendingSharedEvent] = useState<AppEvent | null>(null);

    // Scroll to event in preview mode with horizontal scroll support
    const scrollToEventInPreview = useCallback((eventId: number | string) => {
        const scrollToEvent = (retries = 10) => {
            const selector = `[data-event-id="${CSS.escape(String(eventId))}"]`;
            const eventCard = document.querySelector(selector);

            if (eventCard) {
                // First, do vertical scroll to bring section into view
                // Use 'inline: nearest' to avoid resetting horizontal scroll
                eventCard.scrollIntoView({
                    behavior: 'smooth',
                    block: 'center',
                    inline: 'nearest'
                });

                // Then, wait a bit and do horizontal scroll
                setTimeout(() => {
                    const freshEventCard = document.querySelector(selector);
                    if (!freshEventCard || !freshEventCard.isConnected) return;

                    // Find the horizontal scroll container (correct class name)
                    const slideContainer = freshEventCard.closest('.ELS-scroller, .USS-scroller, .EHLV-list');

                    if (slideContainer && slideContainer.isConnected) {
                        // Get fresh positions after vertical scroll
                        const cardRect = getSafeRect(freshEventCard);
                        const containerRect = getSafeRect(slideContainer);
                        if (!cardRect || !containerRect) return;

                        // Calculate scroll position to center the card
                        const cardCenter = cardRect.left + (cardRect.width / 2);
                        const containerCenter = containerRect.left + (containerRect.width / 2);
                        const scrollOffset = cardCenter - containerCenter;

                        slideContainer.scrollTo({
                            left: slideContainer.scrollLeft + scrollOffset,
                            behavior: 'smooth'
                        });
                    }
                }, 200); // [Optimization] Reduced from 500ms

                // Highlight animation
                eventCard.classList.add('qr-highlighted');
                setTimeout(() => {
                    eventCard.classList.remove('qr-highlighted');
                }, 6000); // 3 pulses × 2s each

            } else if (retries > 0) {
                // Retry if DOM not ready
                setTimeout(() => scrollToEvent(retries - 1), 300);
            }
        };

        scrollToEvent();
    }, []);

    // QR Code & Deep Link Handling
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const eventId = params.get("event")?.trim();
        const source = params.get("from");

        if (eventId) {
            // Cafe24 IDs include UUIDs and regular-social:<rule>:<date>. Never truncate a prefix.
            const id = eventId.replace(/^social-/, "");
            if (!id || id === "." || id === "..") return;
            const isQrOrEdit = source === "qr" || source === "edit";

            if (isQrOrEdit) {
                // QR/Edit: 로딩 표시 후 스크롤
                setQrLoading(true);
            }

            const loadEventAndScroll = async () => {
                try {
                    const event = isCafe24EventsBackendEnabled
                        ? await fetchCafe24EventById(id)
                        : (await cafe24.from("events").select("*").eq("id", id).maybeSingle()).data;

                    if (event) {
                        if (isQrOrEdit) {
                            // QR/Edit: 달 이동 후 DOM 렌더 대기 → 스크롤
                            const eventDate = event.start_date || event.date;
                            if (eventDate) setCurrentMonth(new Date(eventDate));
                            setTimeout(() => {
                                setQrLoading(false);
                                scrollToEventInPreview(id);
                            }, 400);
                        } else {
                            // 공유 링크: pendingSharedEvent로 전달 → Page.tsx에서 setSelectedEvent 호출
                            setPendingSharedEvent(event as AppEvent);
                        }
                    } else {
                        setQrLoading(false);
                    }
                } catch (error) {
                    console.error("QR/Deep link error:", error);
                    setQrLoading(false);
                }
            };

            loadEventAndScroll();

            // Clean up URL parameters
            window.history.replaceState({}, "", window.location.pathname);
        }
    }, [setCurrentMonth, scrollToEventInPreview]);

    return {
        qrLoading,
        highlightEvent,
        setHighlightEvent,
        sharedEventId,
        setSharedEventId,
        scrollToEventInPreview,
        pendingSharedEvent,
        setPendingSharedEvent
    };
}
