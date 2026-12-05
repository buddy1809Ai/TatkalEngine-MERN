import { useState, useEffect } from "react";
import MoviesHomePage from "./MoviesHomePage";
import MovieDetailsPage from "./MovieDetailsPage";
import MovieSeatSelectionPage from "./MovieSeatSelectionPage";
import MovieCheckoutPage from "./MovieCheckoutPage";
import MovieBookingPass from "./MovieBookingPass";

/**
 * Coordinates the complete Movie Ticket Booking experience inside the TatkalEngine MERN SPA:
 * Browse Movies -> Movie Details & Showtimes -> Interactive Seat Map -> Checkout -> QR E-Ticket.
 * Syncs exact selected movie/show/hold/ticket in URL hash so refreshing the page preserves state cleanly.
 */
export default function MoviesModule({
  routeState,
  onNavigateHash,
  city,
  onCityChange,
  token,
  isAuthenticated,
  authLoading = false,
  liveRefreshTick,
  onRequireAuth,
  onActiveShowChange,
  onViewMovieBookings,
  onBookingCreated
}) {
  const [activeHoldData, setActiveHoldData] = useState(null);
  const [confirmedBooking, setConfirmedBooking] = useState(null);
  const [selectedDate, setSelectedDate] = useState(routeState.date || "");

  const view = routeState.movieView || "HOME";
  const movieSlug = routeState.movieSlug || "";
  const showId = routeState.showId || "";
  const holdToken = routeState.holdToken || "";
  const bookingReference = routeState.bookingReference || "";

  useEffect(() => {
    if (view === "SEATS" && showId) {
      onActiveShowChange?.(showId);
    } else {
      onActiveShowChange?.("");
    }
    return () => {
      onActiveShowChange?.("");
    };
  }, [view, showId, onActiveShowChange]);

  const handleSelectMovie = (movie) => {
    if (!movie?.slug) return;
    setSelectedDate("");
    setActiveHoldData(null);
    setConfirmedBooking(null);
    onNavigateHash(`#movies/${encodeURIComponent(movie.slug)}`);
  };

  const handleSelectShow = ({ movie, show }) => {
    if (!movie?.slug || !show?.id) return;
    setActiveHoldData(null);
    setConfirmedBooking(null);
    onNavigateHash(`#movies/${encodeURIComponent(movie.slug)}/seats/${encodeURIComponent(show.id)}`);
  };

  const handleProceedToCheckout = (holdResult) => {
    setActiveHoldData(holdResult);
    onNavigateHash(`#movies/checkout/${encodeURIComponent(holdResult.holdToken)}`);
  };

  const handleBookingConfirmed = (booking) => {
    setConfirmedBooking(booking);
    setActiveHoldData(null);
    onBookingCreated?.(booking);
    onNavigateHash(`#movies/ticket/${encodeURIComponent(booking.bookingReference)}`);
  };

  if (view === "TICKET" && bookingReference) {
    return (
      <MovieBookingPass
        key={bookingReference}
        booking={
          confirmedBooking?.bookingReference === bookingReference ? confirmedBooking : null
        }
        bookingReference={bookingReference}
        token={token}
        authLoading={authLoading}
        onRequireAuth={onRequireAuth}
        onViewBookings={onViewMovieBookings}
        onBackToMovies={() => onNavigateHash("#movies")}
      />
    );
  }

  if (view === "CHECKOUT" && holdToken) {
    return (
      <MovieCheckoutPage
        key={holdToken}
        holdToken={holdToken}
        initialHoldData={activeHoldData?.holdToken === holdToken ? activeHoldData : null}
        token={token}
        isAuthenticated={isAuthenticated}
        onRequireAuth={onRequireAuth}
        onBackToSeatMap={(slug, targetShowId) => {
          if (slug && targetShowId) {
            onNavigateHash(
              `#movies/${encodeURIComponent(slug)}/seats/${encodeURIComponent(targetShowId)}`
            );
          } else if (slug) {
            onNavigateHash(`#movies/${encodeURIComponent(slug)}`);
          } else {
            onNavigateHash("#movies");
          }
        }}
        onBookingConfirmed={handleBookingConfirmed}
      />
    );
  }

  if (view === "SEATS" && showId) {
    return (
      <MovieSeatSelectionPage
        key={showId}
        movieSlug={movieSlug}
        showId={showId}
        token={token}
        isAuthenticated={isAuthenticated}
        liveRefreshTick={liveRefreshTick}
        onBackToMovieDetails={(slug) =>
          onNavigateHash(slug ? `#movies/${encodeURIComponent(slug)}` : "#movies")
        }
        onRequireAuth={onRequireAuth}
        onProceedToCheckout={handleProceedToCheckout}
      />
    );
  }

  if (view === "DETAILS" && movieSlug) {
    return (
      <MovieDetailsPage
        key={movieSlug}
        movieSlug={movieSlug}
        city={city}
        onCityChange={onCityChange}
        initialDate={selectedDate}
        onDateChange={setSelectedDate}
        onBackToMovies={() => onNavigateHash("#movies")}
        onSelectShow={handleSelectShow}
      />
    );
  }

  return (
    <MoviesHomePage
      city={city}
      onCityChange={onCityChange}
      onSelectMovie={handleSelectMovie}
    />
  );
}
