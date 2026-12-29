import { useReportPage } from './useReportPage';
import { useState, useEffect } from 'react';
import { cafe24 } from '../lib/cafe24Client';
import { useAuth } from '../contexts/AuthContext';
import "./BoardUserManagementModal.css"; // Reuse BOUM styles
import "../pages/admin/secure-members/page.css"; // Reuse custom overrides

interface AdminSecureMembersModalProps {
    isOpen: boolean;
    onClose: () => void;
}

interface BoardUser {
    id: number;
    user_id: string;
    nickname: string;
    email: string | null;
    provider: string | null;
    created_at: string;
    profile_image?: string;
}

export default function AdminSecureMembersModal({ isOpen, onClose }: AdminSecureMembersModalProps) {
    const { isAdmin } = useAuth();
    const [users, setUsers] = useState<BoardUser[]>([]);
    const [filteredUsers, setFilteredUsers] = useState<BoardUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');

    useEffect(() => {
        if (isOpen && isAdmin) {
            loadUsers();
        }
    }, [isOpen, isAdmin]);

    useEffect(() => {
        filterUsers();
    }, [searchTerm, users]);

    const loadUsers = async () => {
        try {
            setLoading(true);
            const { data, error } = await cafe24
                .from('board_users')
                .select('id, user_id, nickname, email, provider, profile_image, created_at')
                .order('created_at', { ascending: false });

            if (error) throw error;
            setUsers(data || []);
        } catch (error) {
            console.error('Error loading users:', error);
        } finally {
            setLoading(false);
        }
    };

    const filterUsers = () => {
        if (!searchTerm.trim()) {
            setFilteredUsers(users);
            return;
        }
        const term = searchTerm.toLowerCase();
        const filtered = users.filter(user =>
            user.nickname.toLowerCase().includes(term) ||
            (user.email && user.email.toLowerCase().includes(term))
        );
        setFilteredUsers(filtered);
    };

    const formatDate = (dateString: string) => {
        return new Date(dateString).toLocaleString('ko-KR', {
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit'
        });
    };

    const page = useReportPage(filteredUsers.length, 7, '회원 목록', searchTerm);
    if (!isOpen) return null;

    return (
        <div className="boum-overlay">
            {/* Reuse boum-container style with overrides for sizing */}
            <div className="secure-members-container" onDragStart={event => event.preventDefault()} translate="no">
                <div className="boum-header">
                    <div className="boum-header-top">
                        <h2 className="boum-title">회원 현황</h2>
                        <button onClick={onClose} className="boum-close-btn" title="닫기">
                            <i className="ri-close-line"></i>
                        </button>
                    </div>

                    <div className="boum-search-area">
                        <div className="boum-search-wrapper">
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="닉네임 또는 이메일 검색"
                                className="boum-search-input"
                            />
                            <i className="boum-search-icon ri-search-line"></i>
                        </div>
                        <button onClick={loadUsers} className="boum-refresh-btn" aria-label="회원 새로고침">
                            <i className="ri-refresh-line"></i>
                        </button>
                    </div>
                </div>

                {page.controls}
                <div className="boum-content" key={page.start}>
                    {loading ? (
                        <div className="boum-loading"><div className="prl-spinner"></div></div>
                    ) : (
                        <div className="boum-table-wrapper">
                            <table className="boum-table">
                                <thead>
                                    <tr className="boum-table-head">
                                        <th className="boum-table-header">가입경로</th>
                                        <th className="boum-table-header">닉네임</th>
                                        <th className="boum-table-header">이메일</th>
                                        <th className="boum-table-header">가입일</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredUsers.slice(page.start, page.end).map((user) => (
                                        <tr key={user.id} className="boum-table-row">
                                            <td className="boum-table-cell boum-text-center">
                                                {user.provider === 'kakao' ? (
                                                    <div title="카카오 가입" className="secure-provider-badge secure-provider-kakao">
                                                        <i className="ri-kakao-talk-fill"></i>
                                                    </div>
                                                ) : user.provider === 'google' ? (
                                                    <div title="구글 가입" className="secure-provider-badge secure-provider-google">
                                                        <i className="ri-google-fill"></i>
                                                    </div>
                                                ) : (
                                                    <span className="secure-cell-email">{user.provider || '-'}</span>
                                                )}
                                            </td>
                                            <td className="boum-table-cell">
                                                <div className="boum-nickname-cell">
                                                    <div className="boum-avatar">
                                                        {user.profile_image ? (
                                                            <img draggable={false}
                                                                src={user.profile_image}
                                                                alt=""
                                                                referrerPolicy="no-referrer"
                                                                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                                            />
                                                        ) : (
                                                            user.nickname.charAt(0)
                                                        )}
                                                    </div>
                                                    <div className="secure-nickname-group">
                                                        <span className="boum-nickname">{user.nickname}</span>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="boum-table-cell secure-cell-email">
                                                {user.email || '-'}
                                            </td>
                                            <td className="boum-table-cell boum-date-text">
                                                {formatDate(user.created_at)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
